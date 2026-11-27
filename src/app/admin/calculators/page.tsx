'use client';

import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, MoreHorizontal } from 'lucide-react';
import { AdminShell } from '@/components/admin/AdminShell';
import { CALCS, LENGTH_UNITS, normalize, type CalcDef, type Field, type Output } from '@/lib/contractor/calcDefs';
import { fmtInches } from '@/lib/contractor/units';

type Raw = Record<string, { a: string; b?: string; unit?: string }>;
const UNIT_LABEL: Record<string, string> = { 'ft-in': 'ft + in', in: 'in', ft: 'ft', mm: 'mm', cm: 'cm', m: 'm' };
const box = 'flex items-center gap-2 rounded-xl border px-4 min-h-[52px] focus-within:ring-2';
const boxStyle = { borderColor: 'var(--color-ivory-dark)', background: 'var(--color-ivory)', '--tw-ring-color': 'var(--color-oak)' } as React.CSSProperties;
const accent = { color: 'var(--color-walnut)' };
const unitStyle = { color: 'var(--color-charcoal)', opacity: 0.62 };

function initial(def: CalcDef): Raw {
  const r: Raw = {};
  for (const f of def.fields) {
    const d = 'default' in f && f.default ? f.default : '';
    if (f.kind === 'length') { const [a, b = ''] = d.includes('|') ? d.split('|') : [d, '']; r[f.key] = { a, b, unit: f.unit }; }
    else r[f.key] = { a: d, unit: f.kind === 'area' ? 'sq ft' : undefined };
  }
  return r;
}

function FieldRow({ f, value, onChange }: { f: Field; value: { a: string; b?: string; unit?: string }; onChange: (v: { a: string; b?: string; unit?: string }) => void }) {
  const [menu, setMenu] = useState(false);
  const input = (val: string, set: (s: string) => void, ph: string, cls = '') => (
    <input inputMode="decimal" value={val} placeholder={ph} onChange={(e) => set(e.target.value)}
      className={`bg-transparent outline-none text-lg tabular-nums min-w-0 ${cls}`} style={{ color: 'var(--color-charcoal)' }} />);
  const unitSelect = (opts: string[], labels: Record<string, string> = {}) => (
    <label className="relative flex items-center gap-1 shrink-0 cursor-pointer" style={accent}>
      <span className="text-base">{labels[value.unit || ''] ?? value.unit}</span><ChevronDown className="w-4 h-4" />
      <select aria-label={`${f.label} unit`} className="absolute inset-0 opacity-0 cursor-pointer" value={value.unit}
        onChange={(e) => onChange({ ...value, unit: e.target.value, b: '' })}>{opts.map((o) => <option key={o} value={o}>{labels[o] || o}</option>)}</select>
    </label>);
  return (
    <div className="mb-4">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[15px]" style={{ color: 'var(--color-charcoal)' }}>{f.label}</span>
        <div className="relative">
          <button type="button" aria-label={`${f.label} options`} onClick={() => setMenu(!menu)} className="p-1 rounded" style={{ color: 'var(--color-stone)' }}><MoreHorizontal className="w-5 h-5" /></button>
          {menu && (
            <div className="absolute right-0 top-8 z-10 w-64 rounded-xl border p-3 text-sm shadow-lg" style={{ background: 'var(--color-ivory)', borderColor: 'var(--color-ivory-dark)' }}>
              {f.help && <p className="mb-2" style={{ color: 'var(--color-charcoal)' }}>{f.help}</p>}
              <button type="button" className="underline" onClick={() => { onChange({ ...value, a: '', b: '' }); setMenu(false); }}>Clear this field</button>
            </div>)}
        </div>
      </div>
      {f.kind === 'length' && value.unit === 'ft-in' && (
        <div className={box} style={boxStyle}>
          <div className="flex-1 flex items-center justify-end gap-1">{input(value.a, (a) => onChange({ ...value, a }), '', 'w-full text-right')}<span style={unitStyle}>ft</span></div>
          <span className="h-6 w-px" style={{ background: 'var(--color-ivory-dark)' }} />
          <div className="flex-1 flex items-center justify-end gap-1">{input(value.b || '', (b) => onChange({ ...value, b }), '', 'w-full text-right')}<span style={unitStyle}>in</span></div>
          {unitSelect(LENGTH_UNITS, { ...UNIT_LABEL, 'ft-in': '' })}
        </div>)}
      {f.kind === 'length' && value.unit !== 'ft-in' && (
        <div className={box} style={boxStyle}>{input(value.a, (a) => onChange({ ...value, a }), '', 'flex-1')}{unitSelect(LENGTH_UNITS, UNIT_LABEL)}</div>)}
      {f.kind === 'area' && (<div className={box} style={boxStyle}>{input(value.a, (a) => onChange({ ...value, a }), '', 'flex-1')}{unitSelect(['sq ft', 'sq m'])}</div>)}
      {f.kind === 'percent' && (<div className={box} style={boxStyle}>{input(value.a, (a) => onChange({ ...value, a }), '', 'flex-1')}<span style={unitStyle}>%</span></div>)}
      {f.kind === 'money' && (<div className={box} style={boxStyle}>{input(value.a, (a) => onChange({ ...value, a }), '', 'flex-1')}<span style={accent}>USD</span></div>)}
      {f.kind === 'number' && (<div className={box} style={boxStyle}>{input(value.a, (a) => onChange({ ...value, a }), '', 'flex-1')}{f.suffix && <span style={unitStyle}>{f.suffix}</span>}</div>)}
      {f.kind === 'select' && (
        <label className={`${box} relative cursor-pointer`} style={boxStyle}>
          <span className="flex-1 text-lg" style={{ color: 'var(--color-charcoal)' }}>{f.options.find((o) => o.value === value.a)?.label}</span><ChevronDown className="w-4 h-4" style={accent} />
          <select aria-label={f.label} className="absolute inset-0 opacity-0 cursor-pointer" value={value.a} onChange={(e) => onChange({ ...value, a: e.target.value })}>
            {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        </label>)}
    </div>);
}

function show(o: Output, v: number | string | undefined) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v === 'string') return v;
  if (o.format === 'length') return fmtInches(v);
  if (o.format === 'money') return v.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  if (o.format === 'int') return String(Math.round(v));
  return v.toLocaleString('en-US', { maximumFractionDigits: 3 });
}

function ResultRow({ o, v }: { o: Output; v: number | string | undefined }) {
  const text = show(o, v);
  const long = o.format === 'text' && text.length > 28;
  return (
    <div className="mb-4">
      <div className="mb-1.5 text-[15px]" style={{ color: 'var(--color-charcoal)' }}>{o.label}</div>
      <div className={`${box} ${long ? 'py-3' : ''}`} style={{ ...boxStyle, background: o.primary ? 'var(--color-ivory-dark)' : 'var(--color-ivory)' }}>
        <span className={`flex-1 tabular-nums ${long ? 'text-sm' : o.primary ? 'text-xl font-semibold' : 'text-lg'} ${long ? '' : 'text-right'}`} style={{ color: 'var(--color-charcoal)' }}>{text}</span>
        {o.unit && <span style={unitStyle}>{o.unit}</span>}
      </div>
    </div>);
}

export default function CalculatorsPage() {
  const [id, setId] = useState('board_feet');
  const def = CALCS.find((c) => c.id === id) || CALCS[0];
  const [raw, setRaw] = useState<Raw>(() => initial(def));
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [costOpen, setCostOpen] = useState(true);

  useEffect(() => { // per-device convenience: remember inputs per calculator
    try { const s = localStorage.getItem('calc:' + id); setRaw(s ? { ...initial(def), ...JSON.parse(s) } : initial(def)); setPrices(JSON.parse(localStorage.getItem('calcp:' + id) || '{}')); }
    catch { setRaw(initial(def)); setPrices({}); }
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveRaw = (next: Raw) => { setRaw(next); try { localStorage.setItem('calc:' + id, JSON.stringify(next)); } catch { /* private mode */ } };
  const savePrices = (next: Record<string, string>) => { setPrices(next); try { localStorage.setItem('calcp:' + id, JSON.stringify(next)); } catch { /* private mode */ } };

  const { result, error } = useMemo(() => {
    const n = normalize(def, raw);
    if (n.error) return { result: null, error: n.error };
    try { return { result: def.compute(n.values), error: '' }; } catch { return { result: null, error: 'Check the inputs' }; }
  }, [def, raw]);

  const costLines = (def.cost || []).map((c) => {
    const qty = Number(result?.[c.qtyKey]);
    const price = Number(prices[c.label]);
    return { ...c, qty, total: Number.isFinite(qty) && price > 0 ? qty * price : null };
  });
  const totalCost = costLines.reduce((a, c) => a + (c.total || 0), 0);
  const groups = Array.from(new Set(CALCS.map((c) => c.group)));

  return (
    <AdminShell title="Calculators">
      <div className="max-w-xl">
        <label className={`${box} relative cursor-pointer mb-4 bg-white`} style={{ ...boxStyle, background: 'white' }}>
          <span className="text-xs uppercase tracking-wider shrink-0" style={{ color: 'var(--color-stone)' }}>Calculator</span>
          <span className="flex-1 text-lg font-medium" style={{ color: 'var(--color-charcoal)' }}>{def.name}</span>
          <ChevronDown className="w-5 h-5" style={accent} />
          <select aria-label="Choose a calculator" className="absolute inset-0 opacity-0 cursor-pointer" value={id} onChange={(e) => setId(e.target.value)}>
            {groups.map((g) => <optgroup key={g} label={g}>{CALCS.filter((c) => c.group === g).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}
          </select>
        </label>

        <section className="rounded-2xl border p-5 sm:p-7 mb-3" style={{ borderColor: 'var(--color-ivory-dark)', background: 'white' }}>
          <h2 className="text-xl font-semibold mb-1" style={{ color: 'var(--color-charcoal)' }}>{def.name}</h2>
          <p className="text-sm mb-5" style={{ color: 'var(--color-stone)' }}>{def.blurb}</p>
          {def.fields.map((f) => <FieldRow key={f.key} f={f} value={raw[f.key] || { a: '' }} onChange={(v) => saveRaw({ ...raw, [f.key]: v })} />)}
          {error && <p className="text-sm mb-3 text-red-600">{error}. Fractions like 4 1/2 or 3/16 are fine.</p>}
          {def.outputs.map((o) => <ResultRow key={o.key} o={o} v={result?.[o.key]} />)}
          {def.note && <p className="text-xs" style={{ color: 'var(--color-stone)' }}>{def.note}</p>}
        </section>

        {def.cost && (
          <section className="rounded-2xl border p-5 sm:p-7 mb-3" style={{ borderColor: 'var(--color-ivory-dark)', background: 'white' }}>
            <button type="button" className="flex items-center gap-4 w-full text-left" onClick={() => setCostOpen(!costOpen)} aria-expanded={costOpen}>
              {costOpen ? <ChevronUp className="w-6 h-6" style={accent} /> : <ChevronDown className="w-6 h-6" style={accent} />}
              <span className="text-xl font-semibold" style={{ color: 'var(--color-charcoal)' }}>Cost</span>
            </button>
            {costOpen && (
              <div className="mt-5">
                {costLines.map((c) => (
                  <div key={c.label} className="mb-4">
                    <div className="mb-1.5 text-[15px]" style={{ color: 'var(--color-charcoal)' }}>{c.label}</div>
                    <div className={box} style={boxStyle}>
                      <input inputMode="decimal" value={prices[c.label] || ''} onChange={(e) => savePrices({ ...prices, [c.label]: e.target.value })}
                        className="bg-transparent outline-none text-lg tabular-nums flex-1 min-w-0" style={{ color: 'var(--color-charcoal)' }} />
                      <span style={accent}>USD</span><span style={unitStyle}>/ {c.per}</span>
                    </div>
                  </div>))}
                <div className="mb-1.5 text-[15px]" style={{ color: 'var(--color-charcoal)' }}>Total cost</div>
                <div className={box} style={{ ...boxStyle, background: 'var(--color-ivory-dark)' }}>
                  <span className="flex-1 text-right text-xl font-semibold tabular-nums" style={{ color: 'var(--color-charcoal)' }}>
                    {totalCost ? totalCost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}</span>
                  <span style={accent}>USD</span>
                </div>
                <p className="text-xs mt-3" style={{ color: 'var(--color-stone)' }}>Material cost only. Estimates add labor, overhead and margin. Use a dated supplier price from Prices &amp; rates.</p>
              </div>)}
          </section>)}
        <p className="text-[11px]" style={{ color: 'var(--color-stone)' }}>Results are mathematical estimates, not verified construction requirements, and don&apos;t replace engineering, code review or professional design approval.</p>
      </div>
    </AdminShell>
  );
}
