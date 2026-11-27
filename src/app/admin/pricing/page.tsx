'use client';

import { useEffect, useState } from 'react';
import { AdminShell, Card, Flag } from '@/components/admin/AdminShell';
import { Button } from '@/components/Button';
import { getSettings, insert, money, q, today, update } from '@/lib/contractor/client';

const STALE_DAYS = 30;

export default function PricingPage() {
  const [settings, setSettings] = useState<any>(null);
  const [mats, setMats] = useState<any[]>([]);
  const [sups, setSups] = useState<any[]>([]);
  const [rates, setRates] = useState<any[]>([]);
  const [m, setM] = useState<Record<string, string>>({ unit: 'each', price_status: 'verified', price_verified_date: today() });
  const [s, setS] = useState<Record<string, string>>({});
  const [r, setR] = useState<Record<string, string>>({ unit: 'hour' });
  const [msg, setMsg] = useState('');

  async function load() {
    const [st, a, b, c] = await Promise.all([getSettings(), q('contractor_materials', (x) => x.order('description')), q('contractor_suppliers', (x) => x.order('name')), q('contractor_labor_rates', (x) => x.order('role'))]);
    setSettings(st); setMats(a); setSups(b); setRates(c);
  }
  useEffect(() => { load().catch((e) => setMsg(e.message)); }, []);
  const run = (fn: () => Promise<unknown>) => async () => { setMsg(''); try { await fn(); await load(); } catch (e: any) { setMsg(e.message); } };
  const age = (d: string | null) => (d ? Math.floor((Date.now() - new Date(d + 'T00:00:00').getTime()) / 86400000) : null);

  async function saveSettings() {
    await update('contractor_settings', 1, { data: settings });
  }
  async function overridePrice(mat: any) {
    const v = prompt(`New unit cost for "${mat.description}" (current ${money(mat.unit_cost)}):`);
    if (!v) return;
    const reason = prompt('Reason for the manual override (kept with the original price):') || '';
    await update('contractor_materials', mat.id, { original_unit_cost: mat.original_unit_cost ?? mat.unit_cost, unit_cost: Number(v),
      override_reason: reason, price_status: 'manual_override', price_verified_date: today() });
  }

  if (!settings) return <AdminShell title="Prices & rates"><Card><p className="text-sm">{msg || 'Loading…'}</p></Card></AdminShell>;
  const P = settings.pricing || {}, T = settings.tax || {}, L = settings.license || {};
  const setP = (k: string, v: string) => setSettings({ ...settings, pricing: { ...P, [k]: v === '' ? null : k === 'method' ? v : Number(v) } });

  return (
    <AdminShell title="Prices & rates">
      {msg && <Card><p className="text-sm text-red-600">{msg}</p></Card>}
      <Card title="Company pricing defaults (used when an estimate leaves a field blank)">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
          <label>Method<select className="input-field mt-1" value={P.method || 'margin'} onChange={(e) => setP('method', e.target.value)}><option>margin</option><option>markup</option></select></label>
          {[['target_margin', 'Target margin'], ['markup', 'Markup'], ['min_margin', 'Minimum margin'], ['overhead_pct', 'Overhead'], ['contingency_pct', 'Contingency'],
            ['fee_pct', 'Card fee %'], ['fee_fixed', 'Card fee $'], ['rounding', 'Round up to $'], ['price_stale_days', 'Price stale after (days)'], ['estimate_valid_days', 'Estimate valid (days)']]
            .map(([k, l]) => <label key={k}>{l}<input type="number" step="any" className="input-field mt-1" value={P[k] ?? ''} onChange={(e) => setP(k, e.target.value)} /></label>)}
        </div>
        <h3 className="font-semibold text-sm mt-4 mb-2">Sales tax</h3>
        <div className="grid sm:grid-cols-3 gap-2 text-sm">
          <label>Treatment<select className="input-field mt-1" value={T.mode || 'unverified'} onChange={(e) => setSettings({ ...settings, tax: { ...T, mode: e.target.value } })}>
            <option value="unverified">Not verified yet (blocks approval)</option><option value="none">No sales tax charged to customer</option><option value="rate">Charge a rate on taxable lines</option></select></label>
          <label>Rate (0.06 = 6%)<input type="number" step="any" className="input-field mt-1" value={T.rate ?? ''} onChange={(e) => setSettings({ ...settings, tax: { ...T, rate: e.target.value === '' ? null : Number(e.target.value) } })} /></label>
        </div>
        <p className="text-[11px] mt-1" style={{ color: 'var(--color-stone)' }}>Research notes (not legal or tax advice): Virginia generally treats contractors installing materials into real property as the consumer of those materials, with no sales tax charged to the customer. Retail sales of furniture and boards are taxable at 6% in Prince William County. Confirm your case with a CPA or Virginia Tax before changing this.</p>
        <h3 className="font-semibold text-sm mt-4 mb-2">Contractor license (shown on documents only when verified)</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
          {[['number', 'License #'], ['class', 'Class (A/B/C)'], ['specialty', 'Specialty']].map(([k, l]) => <label key={k}>{l}<input className="input-field mt-1" value={L[k] || ''} onChange={(e) => setSettings({ ...settings, license: { ...L, [k]: e.target.value } })} /></label>)}
          <label className="flex items-center gap-2 mt-6"><input type="checkbox" checked={L.verified === true} onChange={(e) => setSettings({ ...settings, license: { ...L, verified: e.target.checked } })} /> Verified with DPOR</label>
        </div>
        <div className="mt-4"><Button size="sm" onClick={run(saveSettings)}>Save settings</Button></div>
      </Card>

      <Card title={`Material price database (${mats.length})`}>
        <p className="text-xs mb-3" style={{ color: 'var(--color-stone)' }}>Never enter a price from memory. Record the link and the date you checked. Overrides keep the original price and a reason. Prices older than {settings.pricing?.price_stale_days || STALE_DAYS} days are flagged in every estimate.</p>
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs" style={{ color: 'var(--color-stone)' }}>
          <th className="py-1 pr-2">Item</th><th className="pr-2">Supplier</th><th className="pr-2">Unit cost</th><th className="pr-2">Checked</th><th>Actions</th></tr></thead>
          <tbody>{mats.map((x) => { const a = age(x.price_verified_date); return (
            <tr key={x.id} className="border-t align-top" style={{ borderColor: 'var(--color-ivory-dark)' }}>
              <td className="py-2 pr-2">{x.description}{x.sku && <span className="text-xs"> · SKU {x.sku}</span>}{x.product_url && <> · <a className="underline text-xs" target="_blank" rel="noreferrer" href={x.product_url}>link</a></>}
                {x.override_reason && <div className="text-[11px]" style={{ color: 'var(--color-stone)' }}>override: {x.override_reason} (was {money(x.original_unit_cost)})</div>}</td>
              <td className="pr-2">{sups.find((sp) => sp.id === x.supplier_id)?.name || '—'}</td>
              <td className="pr-2 whitespace-nowrap">{money(x.unit_cost)}/{x.unit} <Flag tone={x.price_status === 'verified' ? 'ok' : 'warn'}>{x.price_status}</Flag></td>
              <td className="pr-2 whitespace-nowrap">{x.price_verified_date || '—'} {a !== null && a > (settings.pricing?.price_stale_days || STALE_DAYS) && <Flag tone="bad">stale</Flag>}</td>
              <td className="whitespace-nowrap"><button className="underline text-xs mr-2" onClick={run(() => update('contractor_materials', x.id, { price_verified_date: today(), price_status: 'verified' }))}>re-verified today</button>
                <button className="underline text-xs" onClick={run(() => overridePrice(x))}>override</button></td></tr>); })}</tbody></table></div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm mt-4">
          {[['description', 'Description *'], ['manufacturer', 'Manufacturer'], ['sku', 'SKU'], ['unit', 'Unit *'], ['unit_cost', 'Unit cost $'], ['product_url', 'Product link'], ['availability', 'Availability'], ['price_verified_date', 'Checked on']]
            .map(([k, l]) => <label key={k}>{l}<input className="input-field mt-1" type={k === 'unit_cost' ? 'number' : k === 'price_verified_date' ? 'date' : 'text'} step="any" value={m[k] || ''} onChange={(e) => setM({ ...m, [k]: e.target.value })} /></label>)}
          <label>Supplier<select className="input-field mt-1" value={m.supplier_id || ''} onChange={(e) => setM({ ...m, supplier_id: e.target.value })}><option value="">—</option>{sups.map((sp) => <option key={sp.id} value={sp.id}>{sp.name}</option>)}</select></label>
          <label>Price status<select className="input-field mt-1" value={m.price_status} onChange={(e) => setM({ ...m, price_status: e.target.value })}><option>verified</option><option>unverified</option><option>quote</option></select></label>
        </div>
        <div className="mt-3"><Button size="sm" variant="secondary" onClick={run(async () => {
          await insert('contractor_materials', { ...m, unit_cost: m.unit_cost ? Number(m.unit_cost) : null, supplier_id: m.supplier_id || null, price_verified_date: m.price_verified_date || null });
          setM({ unit: 'each', price_status: 'verified', price_verified_date: today() }); })}>Add material</Button></div>
      </Card>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card title="Labor & service rates">
          <ul className="text-sm space-y-1 mb-3">{rates.map((x) => (
            <li key={x.id} className="flex flex-wrap gap-2 items-center"><b>{x.role}</b> {money(Number(x.rate))}/{x.unit} {x.approved ? <Flag tone="ok">approved</Flag> : <Flag tone="warn">not approved</Flag>}
              {!x.approved && <button className="underline text-xs" onClick={run(() => update('contractor_labor_rates', x.id, { approved: true }))}>approve</button>}
              {x.source && <span className="text-[11px]" style={{ color: 'var(--color-stone)' }}>{x.source}</span>}</li>))}</ul>
          <div className="grid grid-cols-2 gap-2 text-sm">
            {[['role', 'Role (e.g. install_helper, travel, delivery)'], ['rate', 'Rate'], ['source', 'Source / note']].map(([k, l]) => <label key={k}>{l}<input className="input-field mt-1" type={k === 'rate' ? 'number' : 'text'} step="any" value={r[k] || ''} onChange={(e) => setR({ ...r, [k]: e.target.value })} /></label>)}
            <label>Unit<select className="input-field mt-1" value={r.unit} onChange={(e) => setR({ ...r, unit: e.target.value })}>{['hour', 'day', 'job', 'sqft', 'lf', 'each', 'percent'].map((u) => <option key={u}>{u}</option>)}</select></label>
          </div>
          <div className="mt-3"><Button size="sm" variant="secondary" onClick={run(async () => { await insert('contractor_labor_rates', { ...r, rate: Number(r.rate), approved: false, effective_date: today() }); setR({ unit: 'hour' }); })}>Add (starts unapproved)</Button></div>
          <p className="text-[11px] mt-2" style={{ color: 'var(--color-stone)' }}>Researched market rates are never approved automatically.</p>
        </Card>
        <Card title="Suppliers">
          <ul className="text-sm space-y-1 mb-3">{sups.map((x) => <li key={x.id}><b>{x.name}</b> {x.type && `· ${x.type}`} {x.website && <a className="underline text-xs" href={x.website} target="_blank" rel="noreferrer">site</a>} {x.verified ? <Flag tone="ok">verified</Flag> : <Flag tone="muted">unverified</Flag>}</li>)}</ul>
          <div className="grid grid-cols-2 gap-2 text-sm">
            {[['name', 'Name *'], ['type', 'Type (hardwood, sheet goods…)'], ['website', 'Website'], ['location', 'Location']].map(([k, l]) => <label key={k}>{l}<input className="input-field mt-1" value={s[k] || ''} onChange={(e) => setS({ ...s, [k]: e.target.value })} /></label>)}
          </div>
          <div className="mt-3"><Button size="sm" variant="secondary" onClick={run(async () => { await insert('contractor_suppliers', s); setS({}); })}>Add supplier</Button></div>
        </Card>
      </div>
    </AdminShell>
  );
}
