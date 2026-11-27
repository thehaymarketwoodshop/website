'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AdminShell, Card, Flag, Stat } from '@/components/admin/AdminShell';
import { Button } from '@/components/Button';
import { adminPost, insert, money, pct, q, today, update } from '@/lib/contractor/client';
import { parseLength } from '@/lib/contractor/units';

const STATUSES = ['intake', 'estimating', 'estimate_sent', 'accepted', 'in_progress', 'completed', 'closed', 'lost', 'on_hold'];
const MILESTONES = ['design_approval', 'field_measure', 'contract', 'deposit', 'material_order', 'material_delivery', 'fabrication',
  'installation', 'inspection', 'walkthrough', 'final_invoice', 'final_payment', 'completion', 'other'];

export default function ProjectPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [p, setP] = useState<any>(null);
  const [data, setData] = useState<any>({ meas: [], ests: [], cos: [], invs: [], time: [], ms: [], receipts: [], rates: [] });
  const [msg, setMsg] = useState('');
  const [co, setCo] = useState<Record<string, string>>({});
  const [entry, setEntry] = useState<Record<string, string>>({ date: today(), role: 'owner_fabrication', hours: '' });
  const [mi, setMi] = useState<Record<string, string>>({ kind: 'installation' });
  const [mm, setMm] = useState<Record<string, string>>({ source: 'field_verified' });

  async function load() {
    const id = params.id;
    const [pr, meas, ests, cos, invs, time, ms, rates] = await Promise.all([
      q('contractor_projects', (x) => x.select('*, contractor_customers(*)').eq('id', id)),
      q('contractor_measurements', (x) => x.eq('project_id', id)), q('contractor_estimates', (x) => x.eq('project_id', id).order('created_at')),
      q('contractor_change_orders', (x) => x.eq('project_id', id).order('created_at')), q('invoices', (x) => x.eq('project_id', id).order('created_at')),
      q('contractor_time_entries', (x) => x.eq('project_id', id).order('date')), q('contractor_milestones', (x) => x.eq('project_id', id).order('due_date')),
      q('contractor_labor_rates'),
    ]);
    const receipts = invs.length ? await q('invoice_receipts', (x) => x.in('invoice_id', invs.map((i: any) => i.id))) : [];
    setP(pr[0]); setData({ meas, ests, cos, invs, time, ms, receipts, rates });
  }
  useEffect(() => { load().catch((e) => setMsg(e.message)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const run = (fn: () => Promise<unknown>) => async () => { setMsg(''); try { await fn(); await load(); } catch (e: any) { setMsg(e.message); } };
  if (!p) return <AdminShell title="Project"><Card><p className="text-sm">{msg || 'Loading…'}</p></Card></AdminShell>;

  // ---- financials (no double counting: only signed invoices make a contract; only paid parts count as cash)
  const signed = (i: any) => ['signed', 'deposit_paid', 'paid'].includes(i.status);
  const collectedCents = (i: any) => i.status === 'paid' ? i.total_cents : i.deposit_paid_at && i.deposit_percent ? Math.round(i.total_cents * i.deposit_percent / 100) : 0;
  const baseEst = data.ests.find((e: any) => e.invoice_id && data.invs.some((i: any) => i.id === e.invoice_id && signed(i)));
  const acceptedCos = data.cos.filter((c: any) => c.status === 'customer_accepted');
  const contract = (baseEst?.approval?.totals?.total_with_tax || 0) + acceptedCos.reduce((a: number, c: any) => a + (c.approval?.totals?.total_with_tax || 0), 0);
  const live = data.invs.filter((i: any) => i.status !== 'void');
  const invoiced = live.reduce((a: number, i: any) => a + i.total_cents, 0) / 100;
  const collected = live.reduce((a: number, i: any) => a + collectedCents(i), 0) / 100;
  const rateFor = (role: string) => Number(data.rates.find((r: any) => r.role === role && r.approved)?.rate ?? data.rates.find((r: any) => r.approved)?.rate ?? 50);
  const hours = data.time.reduce((a: number, t: any) => a + Number(t.hours), 0);
  const laborCost = data.time.reduce((a: number, t: any) => a + Number(t.hours) * rateFor(t.role), 0);
  const receiptCost = data.receipts.reduce((a: number, r: any) => a + r.amount_cents, 0) / 100;
  const t = baseEst?.approval?.totals;
  const pretax = contract - (t?.tax || 0);
  const actualProfit = contract ? pretax - receiptCost - laborCost - pretax * 0.029 : null;

  async function addCo() {
    const lines: any[] = [];
    if (co.mat) { const [d, qty, unit, cost] = co.mat.split('|').map((s) => s.trim()); lines.push({ type: 'material', description: d, qty, unit, unit_cost: cost, price_status: 'unverified', customer_description: d }); }
    if (Number(co.hours)) lines.push({ type: 'labor', description: 'Labor', customer_description: 'Additional labor', hours: co.hours, labor_role: 'owner_fabrication' });
    if (!co.requested_change || !lines.length) throw new Error('Describe the change and add at least one cost line');
    const base = data.ests.find((e: any) => e.invoice_id) || data.ests[data.ests.length - 1];
    await insert('contractor_change_orders', { project_id: p.id, estimate_id: base?.id || null, requested_change: co.requested_change,
      reason: co.reason || null, lines, pricing: base?.pricing || {}, schedule_impact_days: Number(co.days || 0) });
    setCo({});
  }
  async function coAction(c: any, action: string) {
    if (action !== 'invoice') {
      const want = `APPROVE ${c.number} v${c.version}`;
      const typed = prompt((action === 'accept' ? 'Record that the CUSTOMER signed/accepted this change order.\n' : 'Approve this change order price (nothing is sent).\n') + `Type exactly: ${want}`);
      if (!typed) return;
      await adminPost(`/api/admin/contractor/change-orders/${c.id}/${action}`, { confirm: typed });
    } else {
      const r = await adminPost(`/api/admin/contractor/change-orders/${c.id}/invoice`);
      alert(`Draft invoice ${r.invoice_no} created. Nothing was sent.\n${(r.warnings || []).join('\n')}`);
    }
  }
  function ics() {
    const rows = data.ms.filter((m: any) => m.due_date && m.status !== 'done');
    const ev = rows.map((m: any) => ['BEGIN:VEVENT', `UID:${m.id}@haymarketwoodshop`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
      `DTSTART;VALUE=DATE:${m.due_date.replace(/-/g, '')}`, `SUMMARY:${m.name} - ${p.title}`.slice(0, 180), 'END:VEVENT'].join('\r\n'));
    const blob = new Blob([['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Haymarket Woodshop//Business OS//EN', ...ev, 'END:VCALENDAR'].join('\r\n')], { type: 'text/calendar' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${p.number}-milestones.ics`; a.click();
  }

  return (
    <AdminShell title={`${p.number} · ${p.title}`} actions={<Button size="sm" onClick={run(async () => {
      const e = await insert('contractor_estimates', { project_id: p.id, title: p.title }); router.push(`/admin/estimates/${e.id}`); })}>New estimate</Button>}>
      {msg && <Card><p className="text-sm text-red-600">{msg}</p></Card>}
      <Card title="Customer & status">
        <div className="grid sm:grid-cols-2 gap-3 text-sm">
          <div><b>{p.contractor_customers?.name}</b>{p.contractor_customers?.company && ` · ${p.contractor_customers.company}`}<br />
            {p.contractor_customers?.email && <a className="underline" href={`mailto:${p.contractor_customers.email}`}>{p.contractor_customers.email}</a>}{' '}
            {p.contractor_customers?.phone && <a className="underline" href={`tel:${p.contractor_customers.phone}`}>{p.contractor_customers.phone}</a>}<br />
            {p.site_address}<br /><span style={{ color: 'var(--color-stone)' }}>{p.category} · permit {p.permit_required}</span></div>
          <div className="grid grid-cols-2 gap-2">
            <label>Status<select className="input-field mt-1" value={p.status} onChange={(e) => run(() => update('contractor_projects', p.id, { status: e.target.value }))()}>
              {STATUSES.map((s) => <option key={s}>{s}</option>)}</select></label>
            <label>% complete<input type="number" min={0} max={100} className="input-field mt-1" defaultValue={p.percent_complete}
              onBlur={(e) => run(() => update('contractor_projects', p.id, { percent_complete: Number(e.target.value) }))()} /></label>
            <label>Target completion<input type="date" className="input-field mt-1" defaultValue={p.target_completion || ''}
              onBlur={(e) => run(() => update('contractor_projects', p.id, { target_completion: e.target.value || null }))()} /></label>
            <label>Completed<input type="date" className="input-field mt-1" defaultValue={p.completed_date || ''}
              onBlur={(e) => run(() => update('contractor_projects', p.id, { completed_date: e.target.value || null }))()} /></label>
          </div>
          {p.description && <p className="sm:col-span-2 whitespace-pre-wrap">{p.description}</p>}
        </div>
      </Card>

      <Card title="Money & profitability">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <Stat label="Contract" value={money(contract)} sub={`${acceptedCos.length} accepted change order(s)`} />
          <Stat label="Invoiced" value={money(invoiced)} /><Stat label="Collected" value={money(collected)} />
          <Stat label="Unbilled" value={money(contract - invoiced)} />
          <Stat label="Expected profit" value={money(t?.profit)} sub={pct(t?.margin)} />
          <Stat label="Actual profit" value={money(actualProfit)} sub={contract ? pct(actualProfit! / pretax) : 'needs signed contract'} />
          <Stat label="Hours est / actual" value={`${t?.labor_hours ?? '—'} / ${hours}`} />
          <Stat label="Receipts (actual costs)" value={money(receiptCost)} sub={t ? `est. materials ${money(t.material_cost)}` : ''} />
        </div>
        <p className="text-[11px] mt-3" style={{ color: 'var(--color-stone)' }}>Contract = the approved estimate whose invoice the customer signed, plus accepted change orders. Cash counts only when paid. Your hours are costed at your approved rate.</p>
      </Card>

      <Card title="Measurements">
        <ul className="text-sm space-y-1 mb-3">{data.meas.map((m: any) => (
          <li key={m.id} className="flex flex-wrap gap-2 items-center"><b>{m.item}</b> {m.value}
            {m.source === 'field_verified' ? <Flag tone="ok">field verified</Flag> : <Flag tone={m.critical ? 'bad' : 'warn'}>{m.source.replace('_', ' ')}</Flag>}
            {m.critical && <Flag tone="muted">critical</Flag>}
            {m.source !== 'field_verified' && <button className="underline text-xs" onClick={run(() => update('contractor_measurements', m.id, { source: 'field_verified', verified_date: today() }))}>Mark field verified</button>}
          </li>))}</ul>
        <div className="flex flex-wrap gap-2 text-sm">
          <input className="input-field !w-36" placeholder="Item" value={mm.item || ''} onChange={(e) => setMm({ ...mm, item: e.target.value })} />
          <input className="input-field !w-32" placeholder={`96 1/2"`} value={mm.value || ''} onChange={(e) => setMm({ ...mm, value: e.target.value })} />
          <select className="input-field !w-40" value={mm.source} onChange={(e) => setMm({ ...mm, source: e.target.value })}><option value="field_verified">field verified</option><option value="customer_provided">customer provided</option><option value="photo_estimate">from photo</option><option value="drawing">from drawing</option></select>
          <label className="flex items-center gap-1"><input type="checkbox" checked={mm.critical === '1'} onChange={(e) => setMm({ ...mm, critical: e.target.checked ? '1' : '' })} />critical</label>
          <Button size="sm" variant="secondary" onClick={run(async () => { let inches = null; try { inches = parseLength(mm.value); } catch { /* raw */ }
            await insert('contractor_measurements', { project_id: p.id, item: mm.item, value: mm.value, inches, source: mm.source, critical: mm.critical === '1',
              verified_date: mm.source === 'field_verified' ? today() : null }); setMm({ source: 'field_verified' }); })}>Add</Button>
        </div>
      </Card>

      <Card title="Estimates">
        {data.ests.length === 0 ? <p className="text-sm" style={{ color: 'var(--color-stone)' }}>None yet.</p> :
          <ul className="text-sm space-y-1">{data.ests.map((e: any) => (
            <li key={e.id}><Link className="underline" href={`/admin/estimates/${e.id}`}>{e.number} v{e.version}</Link> · {e.title} · <Flag tone={e.status === 'draft' ? 'warn' : 'ok'}>{e.status}</Flag>
              {e.approval?.totals && <> · {money(e.approval.totals.total_with_tax)}</>}</li>))}</ul>}
      </Card>

      <Card title="Change orders">
        <ul className="text-sm space-y-2 mb-3">{data.cos.map((c: any) => (
          <li key={c.id} className="flex flex-wrap gap-2 items-center"><b>{c.number} v{c.version}</b> {c.requested_change} <Flag tone={c.status === 'customer_accepted' ? 'ok' : 'warn'}>{c.status}</Flag>
            {c.approval?.totals && money(c.approval.totals.total_with_tax)}
            {c.status === 'draft' && <button className="underline text-xs" onClick={run(() => coAction(c, 'approve'))}>Approve…</button>}
            {c.status === 'approved' && <button className="underline text-xs" onClick={run(() => coAction(c, 'accept'))}>Customer accepted…</button>}
            {c.status === 'customer_accepted' && !c.invoice_id && <button className="underline text-xs" onClick={run(() => coAction(c, 'invoice'))}>Create draft invoice</button>}
          </li>))}</ul>
        <div className="grid sm:grid-cols-2 gap-2 text-sm">
          <input className="input-field" placeholder="Requested change (e.g. add 2 floating shelves)" value={co.requested_change || ''} onChange={(e) => setCo({ ...co, requested_change: e.target.value })} />
          <input className="input-field" placeholder="Reason" value={co.reason || ''} onChange={(e) => setCo({ ...co, reason: e.target.value })} />
          <input className="input-field" placeholder="Material: description | qty | unit | unit cost" value={co.mat || ''} onChange={(e) => setCo({ ...co, mat: e.target.value })} />
          <div className="flex gap-2"><input className="input-field" type="number" placeholder="Labor hours" value={co.hours || ''} onChange={(e) => setCo({ ...co, hours: e.target.value })} />
            <input className="input-field" type="number" placeholder="Schedule +days" value={co.days || ''} onChange={(e) => setCo({ ...co, days: e.target.value })} /></div>
        </div>
        <div className="mt-2"><Button size="sm" variant="secondary" onClick={run(addCo)}>Create draft change order</Button></div>
        <p className="text-[11px] mt-2" style={{ color: 'var(--color-stone)' }}>The original contract is never edited. A change order is authorized work only after the customer accepts it.</p>
      </Card>

      <Card title="Invoices for this project">
        {data.invs.length === 0 ? <p className="text-sm" style={{ color: 'var(--color-stone)' }}>None yet. Approve an estimate, then create its draft invoice.</p> :
          <ul className="text-sm space-y-1">{data.invs.map((i: any) => (
            <li key={i.id}><Link className="underline" href={`/admin/invoices/${i.id}`}>{i.invoice_no}</Link> · {money(i.total_cents / 100)} · <Flag tone={i.status === 'paid' ? 'ok' : i.status === 'void' ? 'muted' : 'warn'}>{i.status}</Flag></li>))}</ul>}
      </Card>

      <div className="grid sm:grid-cols-2 gap-4">
        <Card title={`Time tracking · ${hours} h`}>
          <div className="flex flex-wrap gap-2 text-sm mb-3">
            <input type="date" className="input-field !w-40" value={entry.date} onChange={(e) => setEntry({ ...entry, date: e.target.value })} />
            <select className="input-field !w-44" value={entry.role} onChange={(e) => setEntry({ ...entry, role: e.target.value })}>{Array.from(new Set(data.rates.map((r: any) => r.role))).map((r: any) => <option key={r}>{r}</option>)}</select>
            <input type="number" step="0.25" className="input-field !w-24" placeholder="Hours" value={entry.hours} onChange={(e) => setEntry({ ...entry, hours: e.target.value })} />
            <Button size="sm" variant="secondary" onClick={run(async () => { await insert('contractor_time_entries', { project_id: p.id, ...entry, hours: Number(entry.hours) }); setEntry({ ...entry, hours: '' }); })}>Log</Button>
          </div>
          <ul className="text-xs space-y-0.5">{data.time.slice(-8).map((t: any) => <li key={t.id}>{t.date} · {t.role} · {t.hours} h</li>)}</ul>
        </Card>
        <Card title="Milestones">
          <ul className="text-sm space-y-1 mb-3">{data.ms.map((m: any) => (
            <li key={m.id} className="flex flex-wrap gap-2 items-center">{m.due_date} · {m.name} <Flag tone={m.status === 'done' ? 'ok' : 'muted'}>{m.status}</Flag>
              {m.status !== 'done' && <button className="underline text-xs" onClick={run(() => update('contractor_milestones', m.id, { status: 'done' }))}>Done</button>}</li>))}</ul>
          <div className="flex flex-wrap gap-2 text-sm">
            <input className="input-field !w-40" placeholder="Name" value={mi.name || ''} onChange={(e) => setMi({ ...mi, name: e.target.value })} />
            <select className="input-field !w-40" value={mi.kind} onChange={(e) => setMi({ ...mi, kind: e.target.value })}>{MILESTONES.map((k) => <option key={k}>{k}</option>)}</select>
            <input type="date" className="input-field !w-40" value={mi.due_date || ''} onChange={(e) => setMi({ ...mi, due_date: e.target.value })} />
            <Button size="sm" variant="secondary" onClick={run(async () => { await insert('contractor_milestones', { project_id: p.id, ...mi }); setMi({ kind: 'installation' }); })}>Add</Button>
          </div>
          {data.ms.length > 0 && <button className="underline text-xs mt-3" onClick={ics}>Download proposed calendar events (.ics)</button>}
          <p className="text-[11px] mt-1" style={{ color: 'var(--color-stone)' }}>Nothing is added to your calendar or shared with the customer until you open the file and add it yourself.</p>
        </Card>
      </div>
    </AdminShell>
  );
}
