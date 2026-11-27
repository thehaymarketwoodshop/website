'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AdminShell, Card, Flag } from '@/components/admin/AdminShell';
import { Button } from '@/components/Button';
import { adminPost, getSettings, money, pct, q, update } from '@/lib/contractor/client';
import { compute, docHash, LINE_TYPES, scheduleAmounts, type EstimateLine } from '@/lib/contractor/estimating';

const TEMPLATES: Record<string, { label: string; pct: number; due: string }[]> = {
  '50 / 50': [{ label: 'Deposit', pct: 50, due: 'On signed acceptance' }, { label: 'Final payment', pct: 50, due: 'On completion' }],
  '30 / 40 / 30': [{ label: 'Deposit', pct: 30, due: 'On signed acceptance' }, { label: 'Progress payment', pct: 40, due: 'Fabrication complete' }, { label: 'Final payment', pct: 30, due: 'On completion' }],
  '25% + milestones': [{ label: 'Deposit', pct: 25, due: 'On signed acceptance' }, { label: 'Milestone 1', pct: 25, due: 'Fabrication complete' }, { label: 'Milestone 2', pct: 25, due: 'Installation started' }, { label: 'Final payment', pct: 25, due: 'On completion' }],
};
const PRICING_FIELDS: [string, string][] = [['target_margin', 'Target margin (0-1)'], ['markup', 'Markup (0-1)'], ['min_margin', 'Minimum margin'], ['overhead_pct', 'Overhead %'],
  ['contingency_pct', 'Contingency %'], ['discount_amount', 'Discount $'], ['discount_pct', 'Discount % (0-1)'], ['price_override', 'Price override $'], ['rounding', 'Round up to $']];

export default function EstimateBuilder({ params }: { params: { id: string } }) {
  const [doc, setDoc] = useState<any>(null);
  const [ctx, setCtx] = useState<any>({ settings: {}, rates: [], mats: [], meas: [], project: null, suppliers: [] });
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ t: 'ok' | 'err'; s: string } | null>(null);
  const [view, setView] = useState<'internal' | 'customer' | 'purchase'>('internal');
  const [savedHash, setSavedHash] = useState('');

  async function load() {
    const [e] = await q('contractor_estimates', (x) => x.eq('id', params.id));
    const [settings, rates, mats, meas, project, suppliers] = await Promise.all([
      getSettings(), q('contractor_labor_rates'), q('contractor_materials'), q('contractor_measurements', (x) => x.eq('project_id', e.project_id)),
      q('contractor_projects', (x) => x.select('*, contractor_customers(*)').eq('id', e.project_id)), q('contractor_suppliers')]);
    setCtx({ settings, rates: rates.map((r: any) => ({ ...r, rate: Number(r.rate) })), mats: mats.map((m: any) => ({ ...m, unit_cost: m.unit_cost === null ? null : Number(m.unit_cost) })),
      meas, project: project[0], suppliers });
    setDoc(e); setDirty(false); setSavedHash(e.approval?.hash || '');
  }
  useEffect(() => { load().catch((e) => setMsg({ t: 'err', s: e.message })); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const calc = useMemo(() => doc ? compute(doc, ctx.settings, ctx.rates, ctx.mats, ctx.meas) : null, [doc, ctx]);
  const [currentHash, setCurrentHash] = useState('');
  useEffect(() => { if (doc) docHash(doc).then(setCurrentHash); }, [doc]);
  const approvalValid = !!doc?.approval && savedHash === currentHash && !dirty;

  if (!doc || !calc) return <AdminShell title="Estimate"><Card><p className="text-sm">{msg?.s || 'Loading…'}</p></Card></AdminShell>;
  const locked = !!doc.invoice_id;
  const set = (patch: Record<string, unknown>) => { setDoc({ ...doc, ...patch }); setDirty(true); };
  const setLine = (i: number, k: keyof EstimateLine, v: unknown) => set({ lines: doc.lines.map((l: any, j: number) => (j === i ? { ...l, [k]: v } : l)) });
  const setPricing = (k: string, v: string) => set({ pricing: { ...doc.pricing, [k]: v === '' ? null : k === 'method' ? v : Number(v) } });
  const roles = Array.from(new Set(ctx.rates.map((r: any) => r.role))) as string[];

  async function save() {
    const fields = ['title', 'presentation', 'expires', 'lines', 'pricing', 'scope', 'exclusions', 'assumptions_customer', 'timeline', 'payment_schedule', 'assumptions', 'risks'];
    const patch: Record<string, unknown> = {};
    fields.forEach((f) => (patch[f] = doc[f]));
    patch.lines = doc.lines.map((l: any, i: number) => ({ ...l, id: l.id || `L${i + 1}` }));
    const r = await update('contractor_estimates', doc.id, patch);
    setMsg({ t: 'ok', s: r.approval ? `Saved v${r.version}.` : doc.approval ? `Saved as v${r.version}. The previous approval was cleared because priced content changed.` : `Saved v${r.version}.` });
    await load();
  }
  const act = (fn: () => Promise<void>) => async () => { setMsg(null); try { await fn(); } catch (e: any) { setMsg({ t: 'err', s: e.message }); } };

  const listField = (k: string, label: string, ph = '') => (
    <label className="block text-sm mb-3">{label}<textarea className="input-field mt-1 min-h-[72px]" placeholder={ph} disabled={locked}
      value={(doc[k] || []).join('\n')} onChange={(e) => set({ [k]: e.target.value.split('\n') })} onBlur={(e) => set({ [k]: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean) })} /></label>);

  const purchase = doc.lines.map((l: any, i: number) => ({ l, r: calc.lines[i] })).filter((x: any) => x.l.type === 'material' && !x.l.optional)
    .reduce((acc: Record<string, any[]>, x: any) => {
      const m = ctx.mats.find((mm: any) => mm.id === x.l.material_id);
      const sup = ctx.suppliers.find((s: any) => s.id === m?.supplier_id)?.name || 'Unassigned supplier';
      (acc[sup] = acc[sup] || []).push({ ...x, m }); return acc; }, {});

  return (
    <AdminShell title={`${doc.number} · v${doc.version}`} actions={<Link className="underline text-sm" href={`/admin/projects/${doc.project_id}`}>← {ctx.project?.number} {ctx.project?.title}</Link>}>
      <Card>
        <div className="flex flex-wrap gap-2 items-center text-sm">
          <Flag tone={doc.status === 'draft' ? 'warn' : 'ok'}>{doc.status}</Flag>
          {approvalValid && <Flag tone="ok">approved, unchanged</Flag>}
          {dirty && <Flag tone="warn">unsaved changes</Flag>}
          {locked && <Flag tone="muted">invoiced: edit with a change order</Flag>}
          <span style={{ color: 'var(--color-stone)' }}>{ctx.project?.contractor_customers?.name}</span>
        </div>
        <div className="grid sm:grid-cols-3 gap-3 mt-3 text-sm">
          <label className="sm:col-span-2">Title<input className="input-field mt-1" disabled={locked} value={doc.title} onChange={(e) => set({ title: e.target.value })} /></label>
          <label>Valid until<input type="date" className="input-field mt-1" disabled={locked} value={doc.expires || ''} onChange={(e) => set({ expires: e.target.value || null })} /></label>
          <label>Customer sees<select className="input-field mt-1" disabled={locked} value={doc.presentation} onChange={(e) => set({ presentation: e.target.value })}>
            <option value="itemized">Itemized section prices</option><option value="fixed">One fixed project price</option></select></label>
          <label>Pricing method<select className="input-field mt-1" disabled={locked} value={doc.pricing?.method || ''} onChange={(e) => setPricing('method', e.target.value)}>
            <option value="">Default ({calc.settings.method})</option><option value="margin">Margin</option><option value="markup">Markup</option></select></label>
        </div>
      </Card>

      <Card title={`Line items (${doc.lines.length})`}>
        <div className="space-y-3">
          {doc.lines.map((l: any, i: number) => {
            const r = calc.lines[i];
            return (
              <div key={i} className="rounded-lg border p-3 text-sm" style={{ borderColor: 'var(--color-ivory-dark)' }}>
                <div className="flex flex-wrap gap-2 items-center mb-2">
                  <select className="input-field !w-auto" disabled={locked} value={l.type} onChange={(e) => setLine(i, 'type', e.target.value)}>{LINE_TYPES.map((tp) => <option key={tp}>{tp}</option>)}</select>
                  <input className="input-field flex-1 min-w-[160px]" disabled={locked} placeholder="Internal description" value={l.description || ''} onChange={(e) => setLine(i, 'description', e.target.value)} />
                  <span className="font-semibold tabular-nums ml-auto">{money(r?.cost)}</span>
                  {!locked && <button className="text-xs underline" onClick={() => set({ lines: doc.lines.filter((_: any, j: number) => j !== i) })}>remove</button>}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                  <input className="input-field col-span-2" disabled={locked} placeholder="Customer wording (optional)" value={l.customer_description || ''} onChange={(e) => setLine(i, 'customer_description', e.target.value)} />
                  <input className="input-field" disabled={locked} placeholder="Section" value={l.section || ''} onChange={(e) => setLine(i, 'section', e.target.value)} />
                  {l.type === 'labor' ? <>
                    <input className="input-field" type="number" step="0.25" disabled={locked} placeholder="Hours" value={l.hours ?? ''} onChange={(e) => setLine(i, 'hours', e.target.value)} />
                    <select className="input-field" disabled={locked} value={l.labor_role || ''} onChange={(e) => setLine(i, 'labor_role', e.target.value)}><option value="">role…</option>{roles.map((x) => <option key={x}>{x}</option>)}</select>
                    <input className="input-field" type="number" step="any" disabled={locked} placeholder={`Rate (default ${money(r?.rate)})`} value={l.unit_cost ?? ''} onChange={(e) => setLine(i, 'unit_cost', e.target.value)} />
                  </> : <>
                    <input className="input-field" type="number" step="any" disabled={locked} placeholder="Qty" value={l.qty ?? ''} onChange={(e) => setLine(i, 'qty', e.target.value)} />
                    <input className="input-field" disabled={locked} placeholder="Unit (sheet, bf, lf…)" value={l.unit || ''} onChange={(e) => setLine(i, 'unit', e.target.value)} />
                    <input className="input-field" type="number" step="any" disabled={locked} placeholder="Waste (0.1 = 10%)" value={l.waste_pct ?? ''} onChange={(e) => setLine(i, 'waste_pct', e.target.value)} />
                    <select className="input-field col-span-2" disabled={locked} value={l.material_id || ''} onChange={(e) => setLine(i, 'material_id', e.target.value || null)}>
                      <option value="">Price database item…</option>{ctx.mats.map((m: any) => <option key={m.id} value={m.id}>{m.description} · {money(m.unit_cost)}/{m.unit} ({m.price_status})</option>)}</select>
                    <input className="input-field" type="number" step="any" disabled={locked} placeholder={l.material_id ? 'Override unit cost' : 'Unit cost'} value={l.unit_cost ?? ''} onChange={(e) => setLine(i, 'unit_cost', e.target.value)} />
                    <select className="input-field" disabled={locked} value={l.price_status || ''} onChange={(e) => setLine(i, 'price_status', e.target.value)}><option value="">price status</option><option>verified</option><option>unverified</option><option>quote</option><option>manual_override</option></select>
                  </>}
                  <label className="flex items-center gap-1"><input type="checkbox" disabled={locked} checked={!!l.optional} onChange={(e) => setLine(i, 'optional', e.target.checked)} /> optional upgrade</label>
                  <label className="flex items-center gap-1"><input type="checkbox" disabled={locked} checked={['yes', 'true', true].includes(l.taxable)} onChange={(e) => setLine(i, 'taxable', e.target.checked ? 'yes' : 'no')} /> taxable</label>
                </div>
                {r && (r.warnings.length > 0 || r.blockers.length > 0) && (
                  <div className="mt-2 flex flex-wrap gap-1">{r.blockers.map((b) => <Flag key={b} tone="bad">{b}</Flag>)}{r.warnings.map((w) => <Flag key={w} tone="warn">{w}</Flag>)}</div>)}
                {r && l.type === 'material' && <p className="text-[11px] mt-1" style={{ color: 'var(--color-stone)' }}>Buy {r.purchase_qty} {l.unit} @ {money(r.unit_cost)}{r.price_date ? ` · checked ${r.price_date}` : ''}</p>}
              </div>);
          })}
        </div>
        {!locked && <div className="flex flex-wrap gap-2 mt-3">
          <Button size="sm" variant="secondary" onClick={() => set({ lines: [...doc.lines, { type: 'material', qty: 1, unit: 'each', waste_pct: 0.1, price_status: 'unverified' }] })}>+ Material</Button>
          <Button size="sm" variant="secondary" onClick={() => set({ lines: [...doc.lines, { type: 'labor', hours: 1, labor_role: roles[0] || 'owner_fabrication' }] })}>+ Labor</Button>
          <Button size="sm" variant="secondary" onClick={() => set({ lines: [...doc.lines, { type: 'subcontract', qty: 1, unit: 'job' }] })}>+ Sub / other</Button>
        </div>}
      </Card>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card title="Pricing adjustments (blank = company default)">
          <div className="grid grid-cols-2 gap-2 text-sm">
            {PRICING_FIELDS.map(([k, label]) => (
              <label key={k}>{label}<input type="number" step="any" className="input-field mt-1" disabled={locked} placeholder={String((calc.settings as any)[k] ?? '')}
                value={doc.pricing?.[k] ?? ''} onChange={(e) => setPricing(k, e.target.value)} /></label>))}
          </div>
          <p className="text-[11px] mt-2" style={{ color: 'var(--color-stone)' }}>Margin = profit ÷ price; markup = profit ÷ cost. A 30% markup is only about a 23% margin.</p>
        </Card>

        <Card title="Totals (internal, live)">
          <table className="w-full text-sm tabular-nums"><tbody>
            {[['Materials (incl. waste ' + money(calc.material_waste_cost) + ')', calc.material_cost], [`Labor (${calc.labor_hours} h)`, calc.labor_cost],
              ...Object.entries(calc.by_type).filter(([k]) => !['material', 'labor'].includes(k)), ['Direct cost', calc.direct_cost],
              [`Overhead ${pct(calc.settings.overhead_pct)}`, calc.overhead], [`Contingency ${pct(calc.settings.contingency_pct)}`, calc.contingency],
              ['Total cost', calc.total_cost], [`Recommended (${calc.settings.method})`, calc.recommended_price], ['Discount', -calc.discount],
              ['Price', calc.price], ['Card fees', calc.fees], [`Tax (${calc.tax_mode})`, calc.tax], ['Customer total', calc.total_with_tax], ['Profit after all costs', calc.profit]]
              .map(([k, v]) => <tr key={String(k)}><td className="py-0.5" style={{ color: 'var(--color-stone)' }}>{k}</td><td className="text-right font-medium">{money(Number(v))}</td></tr>)}
            <tr><td style={{ color: 'var(--color-stone)' }}>Margin / markup</td><td className="text-right font-medium">{pct(calc.margin)} / {pct(calc.markup_achieved)}</td></tr>
            <tr><td style={{ color: 'var(--color-stone)' }}>Pay per labor hour (incl. wage)</td><td className="text-right font-medium">{money(calc.effective_pay_per_labor_hour)}</td></tr>
          </tbody></table>
          {calc.blockers.length > 0 && <div className="mt-3"><p className="text-xs font-semibold" style={{ color: '#b42318' }}>Blocks approval</p><ul className="text-xs list-disc pl-4">{calc.blockers.map((b) => <li key={b}>{b}</li>)}</ul></div>}
          {calc.warnings.length > 0 && <div className="mt-2"><p className="text-xs font-semibold" style={{ color: '#9a6400' }}>Warnings</p><ul className="text-xs list-disc pl-4">{calc.warnings.map((b) => <li key={b}>{b}</li>)}</ul></div>}
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card title="Customer-facing text">
          <label className="block text-sm mb-3">Scope of work<textarea className="input-field mt-1 min-h-[96px]" disabled={locked} value={doc.scope} onChange={(e) => set({ scope: e.target.value })} /></label>
          {listField('exclusions', 'Not included (one per line)', 'Electrical work\nWall repair or painting')}
          {listField('assumptions_customer', 'Assumptions the customer should know (one per line)')}
          <label className="block text-sm">Timeline<textarea className="input-field mt-1" disabled={locked} value={doc.timeline} onChange={(e) => set({ timeline: e.target.value })} /></label>
        </Card>
        <Card title="Payment schedule (chosen per project, never automatic)">
          <div className="flex flex-wrap gap-2 mb-3">{Object.keys(TEMPLATES).map((k) => <Button key={k} size="sm" variant="secondary" disabled={locked} onClick={() => set({ payment_schedule: TEMPLATES[k] })}>{k}</Button>)}</div>
          {(doc.payment_schedule || []).map((s: any, i: number) => (
            <div key={i} className="grid grid-cols-6 gap-2 mb-2 text-sm">
              <input className="input-field col-span-2" disabled={locked} value={s.label} onChange={(e) => set({ payment_schedule: doc.payment_schedule.map((x: any, j: number) => j === i ? { ...x, label: e.target.value } : x) })} />
              <input className="input-field" type="number" disabled={locked} value={s.pct} onChange={(e) => set({ payment_schedule: doc.payment_schedule.map((x: any, j: number) => j === i ? { ...x, pct: Number(e.target.value) } : x) })} />
              <input className="input-field col-span-3" disabled={locked} value={s.due} onChange={(e) => set({ payment_schedule: doc.payment_schedule.map((x: any, j: number) => j === i ? { ...x, due: e.target.value } : x) })} />
            </div>))}
          {(doc.payment_schedule || []).length > 0 && <p className="text-xs" style={{ color: 'var(--color-stone)' }}>{scheduleAmounts(doc.payment_schedule, calc.total_with_tax).map((s) => `${s.label} ${money(s.amount_due)}`).join(' · ')}</p>}
          <p className="text-[11px] mt-2" style={{ color: 'var(--color-stone)' }}>Website invoices collect a deposit and a balance. For 3+ payments, the middle ones are billed separately. Check the Virginia notes on deposits in the compliance doc.</p>
          {listField('assumptions', 'Internal assumptions (not shown to customer)')}
          {listField('risks', 'Risks (internal)')}
        </Card>
      </div>

      <Card>
        <div className="flex gap-2 mb-3 text-sm">{(['internal', 'customer', 'purchase'] as const).map((v) => <Button key={v} size="sm" variant={view === v ? 'primary' : 'secondary'} onClick={() => setView(v)}>{v === 'internal' ? 'Internal' : v === 'customer' ? 'Customer preview' : 'Purchase list'}</Button>)}</div>
        {view === 'customer' && (
          <div className="rounded-lg border border-dashed p-4 text-sm" style={{ borderColor: 'var(--color-stone)' }}>
            <p className="font-semibold">{doc.title}</p><p className="whitespace-pre-wrap my-2">{doc.scope}</p>
            {doc.presentation === 'fixed' ? <ul className="list-disc pl-5">{calc.customer_sections.map((s) => <li key={s.name}>{s.name}{s.items.length ? `: ${s.items.join('; ')}` : ''}</li>)}</ul> :
              <table className="w-full"><tbody>{calc.customer_sections.map((s) => <tr key={s.name}><td className="py-1 pr-2"><b>{s.name}</b><br /><span className="text-xs">{s.items.join('; ')}</span></td><td className="text-right tabular-nums">{money(s.price)}</td></tr>)}</tbody></table>}
            <p className="text-right font-semibold mt-2">Total {money(calc.total_with_tax)}</p>
            {calc.options.length > 0 && <p className="text-xs mt-2">Optional upgrades: {calc.options.map((o) => `${o.description} (${money(o.price)})`).join('; ')}</p>}
            {(doc.exclusions || []).filter(Boolean).length > 0 && <p className="text-xs mt-2">Not included: {doc.exclusions.filter(Boolean).join('; ')}</p>}
            <p className="text-[11px] mt-3" style={{ color: 'var(--color-stone)' }}>No costs, margins or supplier prices appear on customer documents.</p>
          </div>)}
        {view === 'purchase' && (Object.keys(purchase).length === 0 ? <p className="text-sm">No material lines.</p> :
          Object.entries(purchase).map(([sup, items]: any) => (
            <div key={sup} className="mb-3 text-sm"><p className="font-semibold">{sup}</p>
              <ul>{items.map((x: any, i: number) => <li key={i}>{x.r.purchase_qty} {x.l.unit} · {x.l.description}{x.m?.sku ? ` (SKU ${x.m.sku})` : ''} · {money(x.r.cost)}{x.m?.product_url && <> · <a className="underline" href={x.m.product_url} target="_blank" rel="noreferrer">link</a></>} <Flag tone={x.r.price_status === 'verified' ? 'ok' : 'warn'}>{x.r.price_status}{x.r.price_date ? ' ' + x.r.price_date : ''}</Flag></li>)}</ul>
            </div>)))}
        {view === 'internal' && <p className="text-sm" style={{ color: 'var(--color-stone)' }}>Totals above are internal. Approve when the numbers are right, then create the draft invoice. Sending stays a separate step on the invoice page.</p>}
      </Card>

      {msg && <Card><p className={`text-sm ${msg.t === 'err' ? 'text-red-600' : ''}`} style={msg.t === 'ok' ? { color: '#0f7b3d' } : {}}>{msg.s}</p></Card>}
      <div className="sticky bottom-0 py-3 flex flex-wrap gap-2" style={{ background: 'var(--color-ivory)' }}>
        {!locked && <Button onClick={act(save)} disabled={!dirty}>Save</Button>}
        {!locked && <Button variant="secondary" disabled={dirty} onClick={act(async () => {
          const want = `APPROVE ${doc.number} v${doc.version}`;
          const typed = prompt(`Final approval of ${doc.number} v${doc.version}: price ${money(calc.price)}, customer total ${money(calc.total_with_tax)}, margin ${pct(calc.margin)}.\nThis does NOT send anything.\n\nType exactly: ${want}`);
          if (!typed) return;
          await adminPost(`/api/admin/contractor/estimates/${doc.id}/approve`, { confirm: typed });
          setMsg({ t: 'ok', s: 'Approved. The price was recomputed and locked on the server.' }); await load(); })}>Approve…</Button>}
        {approvalValid && !locked && <Button variant="secondary" onClick={act(async () => {
          const r = await adminPost(`/api/admin/contractor/estimates/${doc.id}/invoice`);
          setMsg({ t: 'ok', s: `Draft invoice ${r.invoice_no} created. Nothing was sent. ${(r.warnings || []).join(' ')} ${r.next}` }); await load(); })}>Create draft invoice</Button>}
        {doc.invoice_id && <Link className="btn-secondary inline-flex" href={`/admin/invoices/${doc.invoice_id}`}>Open invoice</Link>}
        <Button variant="ghost" onClick={act(async () => { const r = await adminPost(`/api/admin/contractor/estimates/${doc.id}/check`);
          setMsg({ t: r.calc.blockers.length ? 'err' : 'ok', s: `Server check: price ${money(r.calc.price)}. ${r.calc.blockers.length ? 'Blockers: ' + r.calc.blockers.join('; ') : 'No blockers.'} ${r.compliance.join(' ')}` }); })}>Server check</Button>
      </div>
    </AdminShell>
  );
}
