// Contractor estimate engine (TypeScript port of the agency's Python engine; parity-tested by
// scripts/contractor-engine-test.ts). Used for live recalculation in the admin builder AND recomputed
// server-side in the approve route, so an approved price never comes only from browser state.
//
// Margin vs markup:
//   margin = profit / price. Price for target margin m: (cost + fixed fee) / (1 - m - fee%).
//   markup = profit / cost.  Price for markup k: cost x (1 + k).  A 30% markup is only ~23% margin.

export type LineType = 'material' | 'labor' | 'subcontract' | 'equipment' | 'delivery' | 'permit' | 'disposal' | 'consumable' | 'fee' | 'other';
export const LINE_TYPES: LineType[] = ['material', 'labor', 'subcontract', 'equipment', 'delivery', 'permit', 'disposal', 'consumable', 'fee', 'other'];
const TYPE_LABELS: Record<string, string> = {
  material: 'Materials', labor: 'Labor', subcontract: 'Subcontracted work', equipment: 'Equipment', delivery: 'Delivery',
  permit: 'Permits', disposal: 'Disposal', consumable: 'Supplies', fee: 'Fees', other: 'Other',
};
const DISCRETE = new Set(['sheet', 'sheets', 'piece', 'pieces', 'pc', 'pcs', 'each', 'ea', 'box', 'boxes', 'gal', 'gallon', 'bag', 'bags',
  'board', 'boards', 'pair', 'pairs', 'set', 'sets', 'roll', 'rolls', 'tube', 'qt']);

export interface EstimateLine {
  id?: string; type: LineType; section?: string; description?: string; customer_description?: string;
  qty?: number | string; unit?: string; waste_pct?: number | string; unit_cost?: number | string | null;
  material_id?: string | null; hours?: number | string; labor_role?: string; price_status?: string; price_date?: string | null;
  source_url?: string; taxable?: boolean | string; optional?: boolean; customer_visible?: boolean | string;
}
export interface Pricing {
  method: 'margin' | 'markup'; target_margin: number; markup: number; min_margin: number; overhead_pct: number;
  contingency_pct: number; fee_pct: number; fee_fixed: number; rounding: number; price_stale_days: number;
  discount_amount: number; discount_pct: number; price_override: number | null; tax_mode: string; tax_rate: number | null;
}
export interface Material { id: string; unit_cost: number | null; price_status: string; price_verified_date: string | null }
export interface LaborRate { id: string; role: string; rate: number; approved: boolean }
export interface Measurement { item: string; source: string; critical: boolean }
export interface PaymentStep { label: string; pct?: number; amount?: number; due?: string }
export interface EstimateDoc {
  lines: EstimateLine[]; pricing?: Partial<Pricing>; payment_schedule?: PaymentStep[]; [k: string]: unknown;
}
export interface Settings { pricing?: Partial<Pricing>; tax?: { mode?: string; rate?: number | null } }

export const DEFAULT_PRICING: Pricing = {
  method: 'margin', target_margin: 0.3, markup: 0.4, min_margin: 0.2, overhead_pct: 0.1, contingency_pct: 0.05,
  fee_pct: 0.029, fee_fixed: 0.3, rounding: 10, price_stale_days: 30, discount_amount: 0, discount_pct: 0,
  price_override: null, tax_mode: 'unverified', tax_rate: null,
};

export const num = (v: unknown, d = 0): number => {
  if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) return d;
  const n = Number(String(v).replace(/[,$]/g, ''));
  return Number.isFinite(n) ? n : d;
};
const r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
const truthy = (v: unknown) => ['yes', 'true', '1'].includes(String(v ?? '').toLowerCase());

export function settingsFor(settings: Settings, doc: Partial<EstimateDoc>): Pricing {
  const s: Pricing = { ...DEFAULT_PRICING, ...(settings.pricing || {}) } as Pricing;
  if (settings.tax?.mode) { s.tax_mode = settings.tax.mode; s.tax_rate = settings.tax.rate ?? null; }
  for (const [k, v] of Object.entries(doc.pricing || {})) {
    if (v !== null && v !== undefined && v !== '') (s as unknown as Record<string, unknown>)[k] = v;
    else if (k === 'price_override') s.price_override = null;
  }
  return s;
}

function roundUp(x: number, step: number) {
  return step > 0 ? Math.ceil(x / step - 1e-9) * step : r2(x);
}

export interface LineResult {
  id: string; type: string; optional: boolean; hours: number; cost: number; qty?: number; waste_pct?: number;
  purchase_qty: number; unit_cost?: number; rate?: number; price_status?: string; price_date?: string | null;
  warnings: string[]; blockers: string[];
}

export function lineCost(line: EstimateLine, i: number, rates: LaborRate[], mats: Material[], s: Pricing, today: Date): LineResult {
  const id = line.id || `L${i + 1}`;
  const warnings: string[] = [], blockers: string[] = [];
  const base = { id, type: line.type, optional: !!line.optional, warnings, blockers };
  if (line.type === 'labor') {
    const hours = num(line.hours) || num(line.qty);
    let rate = 0;
    if (String(line.unit_cost ?? '').trim()) rate = num(line.unit_cost);
    else {
      const rows = rates.filter((r) => r.role === (line.labor_role || 'owner'));
      const pick = rows.find((r) => r.approved) || rows[0];
      if (!pick) blockers.push(`no labor rate for role '${line.labor_role}'`);
      else { rate = num(pick.rate); if (!pick.approved) warnings.push(`labor rate for '${line.labor_role}' is not approved`); }
    }
    return { ...base, hours, rate, cost: r2(hours * rate), purchase_qty: hours };
  }
  const qty = num(line.qty), waste = num(line.waste_pct);
  const need = qty * (1 + waste);
  const unit = String(line.unit || '').trim().toLowerCase();
  const purchase = line.type === 'material' && DISCRETE.has(unit) ? Math.ceil(need - 1e-9) : Math.round(need * 10000) / 10000;
  const mat = line.material_id ? mats.find((m) => m.id === line.material_id) : undefined;
  let uc: unknown = line.unit_cost;
  if ((uc === null || uc === undefined || String(uc).trim() === '') && mat) uc = mat.unit_cost;
  const status = line.price_status || mat?.price_status || 'unverified';
  const pdate = line.price_date || mat?.price_verified_date || null;
  if (String(uc ?? '').trim() === '') blockers.push('missing unit cost');
  if (line.type === 'material') {
    if (status === 'unverified') warnings.push('unverified price');
    if (pdate) {
      const age = Math.floor((today.getTime() - new Date(pdate + 'T00:00:00').getTime()) / 86400000);
      if (age > s.price_stale_days) warnings.push(`price is ${age} days old (limit ${Math.round(s.price_stale_days)})`);
    } else if (status === 'verified') warnings.push('verified price has no date');
  }
  return { ...base, hours: 0, qty, waste_pct: waste, purchase_qty: purchase, unit_cost: num(uc), price_status: status,
    price_date: pdate, cost: r2(purchase * num(uc)) };
}

export interface Section { name: string; items: string[]; price: number }
export interface EstimateResult {
  settings: Pricing; lines: LineResult[]; by_type: Record<string, number>; direct_cost: number; material_cost: number;
  material_waste_cost: number; labor_cost: number; labor_hours: number; overhead: number; contingency: number;
  total_cost: number; recommended_price: number; price_before_discount: number; discount: number; price: number;
  fees: number; profit: number; margin: number | null; markup_achieved: number | null;
  effective_pay_per_labor_hour: number | null; profit_per_labor_hour: number | null; tax_mode: string; tax: number;
  total_with_tax: number; options: { id: string; description: string; price: number; cost: number }[];
  customer_sections: Section[]; warnings: string[]; blockers: string[];
}

export function compute(doc: EstimateDoc, settings: Settings, rates: LaborRate[] = [], mats: Material[] = [],
                        measurements: Measurement[] = [], today: Date = new Date()): EstimateResult {
  const s = settingsFor(settings, doc);
  const lines = doc.lines || [];
  const costed = lines.map((l, i) => ({ r: lineCost(l, i, rates, mats, s, today), src: l }));
  const base = costed.filter((c) => !c.r.optional);
  const by_type: Record<string, number> = {};
  for (const c of base) by_type[c.r.type] = r2((by_type[c.r.type] || 0) + c.r.cost);
  const direct = r2(base.reduce((a, c) => a + c.r.cost, 0));
  const material_cost = r2(base.filter((c) => c.r.type === 'material').reduce((a, c) => a + c.r.cost, 0));
  const material_waste_cost = r2(base.filter((c) => c.r.type === 'material')
    .reduce((a, c) => a + (c.r.purchase_qty - (c.r.qty || 0)) * (c.r.unit_cost || 0), 0));
  const labor_cost = by_type.labor || 0;
  const hours = r2(base.reduce((a, c) => a + c.r.hours, 0));
  const overhead = r2(direct * num(s.overhead_pct));
  const contingency = r2(direct * num(s.contingency_pct));
  const total_cost = r2(direct + overhead + contingency);
  const feePct = num(s.fee_pct), feeFixed = num(s.fee_fixed);
  let recommended: number;
  if (s.method === 'markup') recommended = total_cost * (1 + num(s.markup));
  else {
    const denom = 1 - num(s.target_margin) - feePct;
    recommended = denom > 0 ? (total_cost + feeFixed) / denom : Infinity;
  }
  recommended = total_cost ? roundUp(recommended, num(s.rounding)) : 0;
  const price = s.price_override !== null && s.price_override !== undefined && String(s.price_override) !== '' ? num(s.price_override) : recommended;
  const discount = r2(num(s.discount_amount) + price * num(s.discount_pct));
  const final = r2(price - discount);
  const fees = r2(final * feePct + (final ? feeFixed : 0));
  const profit = r2(final - total_cost - fees);
  const margin = final ? Math.round((profit / final) * 10000) / 10000 : null;
  const nonLabor = total_cost - labor_cost;
  const perHour = hours ? r2((final - nonLabor - fees) / hours) : null;
  const taxableCost = base.filter((c) => truthy(c.src.taxable)).reduce((a, c) => a + c.r.cost, 0);
  const tax = s.tax_mode === 'rate' ? r2(final * (direct ? taxableCost / direct : 0) * num(s.tax_rate)) : 0;

  const factorCost = 1 + num(s.overhead_pct) + num(s.contingency_pct);
  const optionPrice = (cost: number) => {
    const c = cost * factorCost;
    if (s.method === 'markup') return roundUp(c * (1 + num(s.markup)), 1);
    return roundUp(c / Math.max(1e-9, 1 - num(s.target_margin) - feePct), 1);
  };
  const options = costed.filter((c) => c.r.optional).map((c) => ({
    id: c.r.id, description: c.src.customer_description || c.src.description || '', price: optionPrice(c.r.cost), cost: c.r.cost }));

  const secs: { name: string; cost: number; items: string[]; price: number }[] = [];
  for (const c of base) {
    const name = c.src.section || TYPE_LABELS[c.r.type] || 'Other';
    let sec = secs.find((x) => x.name === name);
    if (!sec) { sec = { name, cost: 0, items: [], price: 0 }; secs.push(sec); }
    sec.cost += c.r.cost;
    if (!['no', 'false', '0'].includes(String(c.src.customer_visible ?? 'yes').toLowerCase())) {
      const d = c.src.customer_description || (['labor', 'fee', 'other'].includes(c.r.type) ? '' : c.src.description || '');
      if (d && !sec.items.includes(d)) sec.items.push(d);
    }
  }
  let allocated = 0;
  secs.forEach((sec, i) => {
    if (i === secs.length - 1) sec.price = r2(final - allocated);
    else { sec.price = direct ? r2(final * (sec.cost / direct)) : 0; allocated += sec.price; }
  });

  const warnings: string[] = [], blockers: string[] = [];
  for (const c of costed) {
    c.r.warnings.forEach((w) => warnings.push(`${c.r.id} (${c.src.description || ''}): ${w}`));
    c.r.blockers.forEach((b) => blockers.push(`${c.r.id} (${c.src.description || ''}): ${b}`));
  }
  if (margin !== null && margin < num(s.min_margin)) {
    warnings.push(`margin ${(margin * 100).toFixed(1)}% is below your approved minimum ${Math.round(num(s.min_margin) * 100)}%`);
    if (discount) warnings.push(`the discount of $${discount.toFixed(2)} pushes margin below the minimum`);
  }
  if (!['rate', 'none'].includes(s.tax_mode)) blockers.push("tax treatment not verified: set it to 'none' or a rate in Pricing settings after checking Virginia rules");
  if (s.tax_mode === 'rate' && !num(s.tax_rate)) blockers.push("tax mode is 'rate' but no tax rate is set");
  const unv = measurements.filter((m) => m.critical && m.source !== 'field_verified');
  if (unv.length) blockers.push('critical measurements not field-verified: ' + unv.map((m) => m.item).join(', '));
  const sched = doc.payment_schedule || [];
  if (!sched.length) blockers.push('no payment schedule chosen (never applied automatically)');
  else if (Math.abs(sched.reduce((a, p) => a + num(p.pct), 0) - 100) > 0.01 && !sched.every((p) => p.amount)) blockers.push('payment schedule percentages must total 100');
  if (!lines.length) blockers.push('estimate has no line items');

  return {
    settings: s, lines: costed.map((c) => c.r), by_type, direct_cost: direct, material_cost, material_waste_cost,
    labor_cost, labor_hours: hours, overhead, contingency, total_cost, recommended_price: recommended,
    price_before_discount: price, discount, price: final, fees, profit, margin,
    markup_achieved: total_cost ? Math.round((profit / total_cost) * 10000) / 10000 : null,
    effective_pay_per_labor_hour: perHour, profit_per_labor_hour: hours ? r2(profit / hours) : null,
    tax_mode: s.tax_mode, tax, total_with_tax: r2(final + tax), options,
    customer_sections: secs.map(({ name, items, price }) => ({ name, items, price })), warnings, blockers,
  };
}

export function scheduleAmounts(schedule: PaymentStep[], total: number) {
  let running = 0;
  return schedule.map((p, i) => {
    const amt = i === schedule.length - 1 && !p.amount ? r2(total - running) : p.amount ? r2(num(p.amount)) : r2((total * num(p.pct)) / 100);
    running += amt;
    return { ...p, index: i, amount_due: amt };
  });
}

export function complianceFlags(categoryInstalled: boolean, regulatedTrade: boolean, price: number, licenseVerified: boolean,
                                permitRequired: string | null) {
  const out: string[] = [];
  if (categoryInstalled && price > 1000 && !licenseVerified)
    out.push('Virginia: installed/improvement work over $1,000 generally requires a DPOR contractor license (Class C and up). No verified license is on file. Confirm before contracting.');
  if (regulatedTrade) out.push('This category can involve regulated trades or permits (electrical, plumbing, structural). Confirm licensing, permits and professional design before quoting.');
  if (!permitRequired || permitRequired === 'unknown' || permitRequired === 'yes')
    out.push(`Permit requirement is '${permitRequired || 'unknown'}': confirm with Prince William County (or the local jurisdiction).`);
  return out;
}

// Stable hash of the customer-facing and priced content. Same key list as the Python engine.
export const HASHED_KEYS = ['project_id', 'title', 'lines', 'pricing', 'presentation', 'scope', 'exclusions', 'timeline',
  'payment_schedule', 'assumptions_customer', 'expires'];
function stable(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v as object).sort().map((k) => JSON.stringify(k) + ':' + stable((v as Record<string, unknown>)[k])).join(',') + '}';
  return JSON.stringify(v ?? null);
}
export async function docHash(doc: Record<string, unknown>, keys: string[] = HASHED_KEYS): Promise<string> {
  const payload: Record<string, unknown> = {};
  for (const k of keys) payload[k] = doc[k] ?? null;
  const bytes = new TextEncoder().encode(stable(payload));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
