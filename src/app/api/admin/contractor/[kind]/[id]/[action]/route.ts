import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { computeDoc, hashOf, logEvent, TABLE, type Kind } from '@/lib/contractor/server';
import { scheduleAmounts, type PaymentStep } from '@/lib/contractor/estimating';
import { computeInvoiceTotals, randomInvoiceNumber } from '@/lib/invoiceMath';
import { DEFAULT_LEGAL_AGREEMENT } from '@/lib/legalAgreement';

// POST /api/admin/contractor/{estimates|change-orders}/{id}/{approve|invoice|accept|check}
//   approve - owner's final price approval. Requires body.confirm === "APPROVE <number> v<version>".
//             Prices are recomputed HERE from the database, never taken from the browser.
//   invoice - converts an approved, unchanged document into a DRAFT website invoice. It does not send:
//             sending stays the existing manual "Send" button on the invoice page.
//   accept  - (change orders) records the customer's written acceptance. Typed confirmation required.
//   check   - recompute and report blockers/warnings without changing anything.
export async function POST(request: NextRequest, { params }: { params: { kind: string; id: string; action: string } }) {
  const admin = await requireAdmin(request);
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const kind = params.kind as Kind;
  if (!TABLE[kind]) return NextResponse.json({ error: 'Unknown document type' }, { status: 404 });
  const body = await request.json().catch(() => ({}));

  const { data: row, error } = await supabaseAdmin.from(TABLE[kind]).select('*').eq('id', params.id).single();
  if (error || !row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const want = `APPROVE ${row.number} v${row.version}`;

  try {
    const { res, compliance, ctx } = await computeDoc(kind, row);
    const hash = await hashOf(kind, row);
    const approvalValid = !!row.approval && row.approval.hash === hash;

    if (params.action === 'check') {
      return NextResponse.json({ calc: res, compliance, approvalValid });
    }

    if (params.action === 'approve') {
      if (body.confirm !== want) return NextResponse.json({ error: `Type exactly: ${want}` }, { status: 409 });
      if (row.invoice_id) return NextResponse.json({ error: 'Already converted to an invoice' }, { status: 409 });
      if (res.blockers.length) return NextResponse.json({ error: 'Cannot approve: ' + res.blockers.join('; '), calc: res }, { status: 409 });
      const totals = { total_cost: res.total_cost, price: res.price, tax: res.tax, total_with_tax: res.total_with_tax,
        profit: res.profit, margin: res.margin, labor_hours: res.labor_hours, material_cost: res.material_cost,
        labor_cost: res.labor_cost, discount: res.discount, fees: res.fees, sections: res.customer_sections, options: res.options };
      const approval = { hash, version: row.version, approved_at: new Date().toISOString(), approved_by: admin.email, totals,
        warnings_acknowledged: [...res.warnings, ...compliance] };
      const { error: upErr } = await supabaseAdmin.from(TABLE[kind]).update({ approval, status: 'approved' }).eq('id', row.id);
      if (upErr) throw upErr;
      await logEvent(admin.email, TABLE[kind], row.id, 'approved', { version: row.version, price: res.price, total: res.total_with_tax });
      return NextResponse.json({ ok: true, approval });
    }

    if (params.action === 'accept') {
      if (kind !== 'change-orders') return NextResponse.json({ error: 'Estimates are accepted by the customer signing the invoice' }, { status: 400 });
      if (body.confirm !== want) return NextResponse.json({ error: `Type exactly: ${want}` }, { status: 409 });
      if (!approvalValid) return NextResponse.json({ error: 'Approve the current version first' }, { status: 409 });
      await supabaseAdmin.from(TABLE[kind]).update({ status: 'customer_accepted', customer_accepted_at: new Date().toISOString() }).eq('id', row.id);
      await logEvent(admin.email, TABLE[kind], row.id, 'customer_accepted', { method: body.method || 'signed', note: body.note || '' });
      return NextResponse.json({ ok: true });
    }

    if (params.action === 'invoice') {
      if (!approvalValid) return NextResponse.json({ error: 'No valid approval for the current version. Approve it first.' }, { status: 409 });
      if (row.invoice_id) return NextResponse.json({ error: 'Already converted', invoice_id: row.invoice_id }, { status: 409 });
      if (kind === 'change-orders' && row.status !== 'customer_accepted' && body.allow_before_acceptance !== true)
        return NextResponse.json({ error: 'Record the customer acceptance before invoicing a change order' }, { status: 409 });
      const t = row.approval.totals;
      const customer = ctx.project.contractor_customers || {};
      const notes: string[] = [];
      const warnings: string[] = [];
      let items: { description: string; unit: string; qty: number; rate: number }[];
      let depositPercent: number | null = null;
      let description: string;
      if (kind === 'estimates') {
        items = (t.sections as { name: string; items: string[]; price: number }[]).map((s) => ({
          description: s.items.length ? `${s.name}: ${s.items.join('; ')}` : s.name, unit: '', qty: 1, rate: s.price }));
        if (row.presentation === 'fixed') items = [{ description: row.title, unit: '', qty: 1, rate: t.price }];
        const sched = scheduleAmounts(row.payment_schedule as PaymentStep[], t.total_with_tax);
        if (sched.length === 2) depositPercent = Number(row.payment_schedule[0].pct) || null;
        else if (sched.length > 2) {
          depositPercent = Number(row.payment_schedule[0].pct) || null;
          warnings.push('The website invoice supports deposit + balance only. The full schedule is in the notes. Bill the middle milestones separately.');
        }
        notes.push('Payment schedule: ' + sched.map((s) => `${s.label} ${s.pct ?? ''}% ($${s.amount_due.toFixed(2)})${s.due ? ' - ' + s.due : ''}`).join('; '));
        if ((row.exclusions || []).length) notes.push('Not included: ' + row.exclusions.join('; '));
        if (row.timeline) notes.push('Timeline: ' + row.timeline);
        if ((t.options || []).length) notes.push('Optional upgrades available: ' + t.options.map((o: { description: string; price: number }) => `${o.description} ($${o.price.toFixed(2)})`).join('; '));
        description = [row.title, row.scope].filter(Boolean).join('\n\n');
        const first = Number(row.payment_schedule[0]?.pct);
        if (!(sched.length === 2 && first === 50))
          warnings.push('The default Custom Work Agreement text describes a 50/50 split with a 25% non-refundable deposit. Edit the agreement on the invoice to match this schedule before sending.');
      } else {
        items = [{ description: `Change order ${row.number}: ${row.requested_change}`, unit: '', qty: 1, rate: t.price }];
        description = `Change order ${row.number} for project ${ctx.project.number}. Schedule impact: ${row.schedule_impact_days} day(s).`;
      }
      if (t.tax) items.push({ description: 'Sales tax', unit: '', qty: 1, rate: t.tax });
      const totals = computeInvoiceTotals(items, 0, 0, 'percent', 0);
      const due = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
      const { data: inv, error: invErr } = await supabaseAdmin.from('invoices').insert({
        invoice_no: randomInvoiceNumber(), status: 'draft',
        buyer_company: customer.company || null, buyer_contact: customer.name || null, buyer_address: customer.billing_address || null,
        buyer_email: customer.email || null, due_date: due, terms: 'Per payment schedule', tax_rate: 0,
        notes: notes.join('\n'), project_description: description, legal_text: DEFAULT_LEGAL_AGREEMENT.trim(),
        deposit_percent: depositPercent, subtotal_cents: totals.subtotalCents, discount_cents: 0, tax_cents: 0,
        total_cents: totals.totalCents, project_id: row.project_id,
        estimate_id: kind === 'estimates' ? row.id : row.estimate_id, change_order_id: kind === 'change-orders' ? row.id : null,
      }).select().single();
      if (invErr || !inv) throw invErr || new Error('invoice insert failed');
      const { error: itemErr } = await supabaseAdmin.from('invoice_items').insert(items.map((it, i) => ({
        invoice_id: inv.id, description: it.description, unit: it.unit || null, qty: it.qty, rate_cents: Math.round(it.rate * 100), sort_order: i })));
      if (itemErr) throw itemErr;
      if (Math.abs(totals.totalCents - Math.round(t.total_with_tax * 100)) > 1)
        warnings.push('Invoice total differs from the approved total by more than 1 cent. Check before sending.');
      await supabaseAdmin.from(TABLE[kind]).update({ invoice_id: inv.id, status: 'invoiced' }).eq('id', row.id);
      if (kind === 'estimates') await supabaseAdmin.from('contractor_projects').update({ status: 'estimate_sent' }).eq('id', row.project_id).in('status', ['intake', 'estimating']);
      await logEvent(admin.email, TABLE[kind], row.id, 'converted_to_invoice', { invoice_id: inv.id, invoice_no: inv.invoice_no, total_cents: totals.totalCents });
      return NextResponse.json({ ok: true, invoice_id: inv.id, invoice_no: inv.invoice_no, warnings,
        next: 'Review the draft on the invoice page (payment methods, agreement text), then use its Send button when you are ready.' });
    }
    return NextResponse.json({ error: 'Unknown action' }, { status: 404 });
  } catch (e) {
    console.error('contractor action failed', e);
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Failed' }, { status: 500 });
  }
}
