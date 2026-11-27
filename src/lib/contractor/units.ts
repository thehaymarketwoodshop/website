// Measurement parsing (imperial with fractions to 1/16" and finer, metric) and construction calculators.
// Results are mathematical estimates, NOT verified construction requirements, and never replace
// engineering, code review or a designer's approval. Waste and rules of thumb are adjustable inputs.

export const BASIS = 'mathematical estimate - verify against field measurements and product specs';
const MM_PER_IN = 25.4;

function numTok(tok: string): number {
  const t = tok.trim();
  let m = t.match(/^(\d+(?:\.\d+)?)[\s-]+(\d+)\/(\d+)$/);
  if (m) return Number(m[1]) + Number(m[2]) / Number(m[3]);
  m = t.match(/^(\d+)\/(\d+)$/);
  if (m) return Number(m[1]) / Number(m[2]);
  const n = Number(t);
  if (!Number.isFinite(n)) throw new Error('cannot parse number: ' + tok);
  return n;
}
const FRAC = String.raw`(?:\d+(?:\.\d+)?(?:[\s-]+\d+\/\d+)?|\d+\/\d+)`;

/** Parse a length to inches: 96, 96", 8', 8' 4-1/2", 8 ft 4 in, 100 3/16, 2.4 m, 245 mm. */
export function parseLength(text: string | number, defaultUnit = 'in'): number {
  if (typeof text === 'number') return toIn(text, defaultUnit);
  let s = String(text).trim().toLowerCase().replace(/[”″]/g, '"').replace(/[’′]/g, "'");
  if (!s) throw new Error('empty measurement');
  let m = s.match(/^(\d+(?:\.\d+)?)\s*(mm|cm|m)$/);
  if (m) return toIn(Number(m[1]), m[2]);
  let ft = 0, found = false;
  m = s.match(new RegExp(`^(${FRAC})\\s*(?:'|ft|feet|foot)\\s*[-,]?\\s*`));
  if (m) { ft = numTok(m[1]); s = s.slice(m[0].length); found = true; }
  const rest = s.trim();
  if (rest) {
    m = rest.match(new RegExp(`^(${FRAC})\\s*(?:"|in|inch|inches)?$`));
    if (!m) throw new Error('cannot parse measurement: ' + text);
    const inch = numTok(m[1]);
    if (!found && !/("|in|inch|inches)$/.test(rest)) return toIn(inch, defaultUnit);
    return ft * 12 + inch;
  }
  if (!found) throw new Error('cannot parse measurement: ' + text);
  return ft * 12;
}

function toIn(v: number, unit: string) {
  const f: Record<string, number> = { in: 1, ft: 12, yd: 36, mm: 1 / MM_PER_IN, cm: 10 / MM_PER_IN, m: 1000 / MM_PER_IN };
  return v * (f[unit] ?? 1);
}

/** 100.5 -> 8' 4-1/2" (rounded to the nearest 1/denom). */
export function fmtInches(x: number, denom = 16): string {
  const neg = x < 0;
  let v = Math.round(Math.abs(x) * denom) / denom;
  let ft = Math.floor(v / 12);
  let rem = v - ft * 12;
  let whole = Math.floor(rem + 1e-9);
  let n = Math.round((rem - whole) * denom), d = denom;
  if (n === d) { whole += 1; n = 0; }
  if (whole === 12) { ft += 1; whole = 0; }
  while (n && n % 2 === 0 && d % 2 === 0) { n /= 2; d /= 2; }
  const ins = n ? (whole ? `${whole}-${n}/${d}` : `${n}/${d}`) : String(whole);
  return (neg ? '-' : '') + (ft ? `${ft}' ${ins}"` : `${ins}"`);
}

const w = (q: number, p: number) => q * (1 + (p || 0));
const r = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
const L = (v: unknown) => parseLength(String(v));
const N = (v: unknown, d = 0) => (v === undefined || v === '' ? d : Number(v));

type Calc = (p: Record<string, string>) => Record<string, unknown>;
export const CALCULATORS: Record<string, { label: string; example: string; fn: Calc }> = {
  board_feet: { label: 'Board feet', example: 'thickness=2, width=10, length=21, qty=8, waste_pct=0.15', fn: (p) => {
    const each = (L(p.thickness) * L(p.width) * L(p.length)) / 144, net = each * N(p.qty, 1);
    return { board_feet_each: r(each, 3), net_board_feet: r(net, 3), board_feet_with_waste: r(w(net, N(p.waste_pct, 0.15))), formula: 'T x W x L / 144 (inches)' }; } },
  linear_feet: { label: 'Linear feet', example: "lengths=8' 4-1/2\"; 6', qty=1, waste_pct=0.1", fn: (p) => {
    const lf = String(p.lengths).split(';').filter(Boolean).reduce((a, x) => a + L(x), 0) * N(p.qty, 1) / 12;
    return { net_linear_feet: r(lf), linear_feet_with_waste: r(w(lf, N(p.waste_pct, 0.1))) }; } },
  square_feet: { label: 'Square footage', example: "length=12', width=10' 6\", waste_pct=0.1", fn: (p) => {
    const a = (L(p.length) * L(p.width)) / 144 * N(p.qty, 1) - N(p.deduct_sqft);
    return { net_square_feet: r(a), square_feet_with_waste: r(w(a, N(p.waste_pct))) }; } },
  cubic: { label: 'Cubic footage', example: "length=10', width=10', depth=4", fn: (p) => {
    const f3 = (L(p.length) * L(p.width) * L(p.depth)) / 1728 * N(p.qty, 1);
    return { cubic_feet: r(f3, 3), cubic_yards: r(f3 / 27, 3) }; } },
  sheet_goods: { label: 'Plywood / sheet goods', example: 'area_sqft=96, sheet_w=48, sheet_l=96, waste_pct=0.15', fn: (p) => {
    const sheet = (L(p.sheet_w || 48) * L(p.sheet_l || 96)) / 144, need = w(N(p.area_sqft), N(p.waste_pct, 0.15)) / sheet;
    return { sheet_sqft: r(sheet), sheets_exact: r(need), sheets: Math.ceil(need - 1e-9), note: 'area-based; confirm with a cut list' }; } },
  lumber_pieces: { label: 'Lumber quantities', example: 'piece_length=21, pieces=8, stock_length=96, kerf=1/8', fn: (p) => {
    const pl = L(p.piece_length), sl = L(p.stock_length || 96), k = L(p.kerf || '1/8');
    if (pl > sl) throw new Error('piece longer than stock');
    const per = Math.floor((sl + k) / (pl + k));
    return { pieces_per_board: per, boards: Math.ceil(w(N(p.pieces), N(p.waste_pct)) / per), offcut_per_board_in: r(sl - per * pl - (per - 1) * k, 3) }; } },
  flooring: { label: 'Flooring', example: 'area_sqft=320, waste_pct=0.1, box_sqft=22.5', fn: (p) => {
    const t = w(N(p.area_sqft), N(p.waste_pct, 0.1));
    return { square_feet_with_waste: r(t), ...(p.box_sqft ? { boxes: Math.ceil(t / N(p.box_sqft) - 1e-9) } : {}) }; } },
  drywall: { label: 'Drywall', example: 'wall_sqft=420, ceiling_sqft=120, openings_sqft=40, sheet_l=96', fn: (p) => {
    const a = N(p.wall_sqft) + N(p.ceiling_sqft) - N(p.openings_sqft), sheet = (48 * L(p.sheet_l || 96)) / 144;
    return { net_square_feet: r(a), sheets: Math.ceil(w(a, N(p.waste_pct, 0.1)) / sheet - 1e-9) }; } },
  paint: { label: 'Paint coverage', example: 'area_sqft=420, coats=2, coverage_sqft_per_gal=350', fn: (p) => {
    const g = w((N(p.area_sqft) * N(p.coats, 2)) / N(p.coverage_sqft_per_gal, 350), N(p.waste_pct, 0.05));
    return { gallons_exact: r(g), gallons: Math.ceil(g - 1e-9), note: 'use the coverage on the product label' }; } },
  concrete: { label: 'Concrete', example: "length=10', width=10', thickness=4, bag_yield_cuft=0.6", fn: (p) => {
    const f3 = (L(p.length) * L(p.width) * L(p.thickness)) / 1728, wf = w(f3, N(p.waste_pct, 0.1));
    return { cubic_yards: r(f3 / 27, 3), cubic_yards_with_waste: r(wf / 27, 3), bags: Math.ceil(wf / N(p.bag_yield_cuft, 0.6) - 1e-9),
      note: 'slab/footing design must follow code or an engineer; check bag yield on the label' }; } },
  trim: { label: 'Trim & molding', example: 'total_lf=120, stock_length_ft=8, waste_pct=0.1', fn: (p) => {
    const need = w(N(p.total_lf), N(p.waste_pct, 0.1));
    return { linear_feet_with_waste: r(need), pieces: Math.ceil(need / N(p.stock_length_ft, 8) - 1e-9) }; } },
  hardware: { label: 'Cabinet hardware', example: 'door_heights=30;30;72, drawers=2', fn: (p) => {
    const hinge = (h: number) => (h <= 40 ? 2 : h <= 60 ? 3 : h <= 80 ? 4 : 5);
    const doors = String(p.door_heights || '').split(/[;,]/).filter((x) => x.trim()).map(L);
    return { hinges: doors.reduce((a, h) => a + hinge(h), 0), pulls: doors.length + N(p.drawers), drawer_slide_pairs: N(p.drawers),
      note: 'hinge rule of thumb (2 to 40", 3 to 60", 4 to 80"); confirm with the hinge maker' }; } },
  cabinet_box: { label: 'Cabinet components', example: 'width=36, height=30, depth=12, qty=2, shelves=1', fn: (p) => {
    const W = L(p.width), H = L(p.height), D = L(p.depth), t = L(p.panel || '3/4'), b = L(p.back || '1/4'), q = N(p.qty, 1), sh = N(p.shelves, 1);
    const inner = W - 2 * t;
    const parts = [['side', 2, H, D], ['top/bottom', 2, inner, D], ['shelf', sh, inner, D - b]] as [string, number, number, number][];
    let area = 0;
    const rows = parts.filter(([, n]) => n).map(([name, n, a, c]) => { area += (n * q * a * c) / 144; return `${n * q} x ${name} ${fmtInches(a)} x ${fmtInches(c)}`; });
    rows.push(`${q} x back ${fmtInches(H)} x ${fmtInches(W)}`);
    return { parts: rows.join(' | '), panel_sqft: r(area), panel_sheets_4x8: Math.ceil((area * 1.15) / 32 - 1e-9),
      back_sheets_4x8: Math.ceil((W * H * q / 144 * 1.15) / 32 - 1e-9), face_frame_lf: r(((2 * H + 2 * W) * q) / 12),
      note: 'simplified carcass; add doors, face frames, toe kicks and joinery allowances' }; } },
  labor_hours: { label: 'Labor hours', example: 'units=8, units_per_hour=0.5, setup_hours=2', fn: (p) => ({
    hours: r(N(p.units) / N(p.units_per_hour, 1) + N(p.setup_hours)), basis: 'production-rate estimate; replace with your history' }) },
  subcontract: { label: 'Subcontractor cost', example: 'quote_amount=2400, markup_pct=0.1', fn: (p) => ({
    cost: N(p.quote_amount), price_with_markup: r(N(p.quote_amount) * (1 + N(p.markup_pct))), note: "use the sub's written quote" }) },
  waste: { label: 'Material waste', example: 'qty=40, waste_pct=0.15', fn: (p) => ({ qty_with_waste: r(w(N(p.qty), N(p.waste_pct, 0.1))) }) },
};

export function runCalc(name: string, input: string): Record<string, unknown> {
  const c = CALCULATORS[name];
  if (!c) throw new Error('unknown calculator');
  const p: Record<string, string> = {};
  for (const part of input.split(/,(?=\s*[a-z_]+\s*=)/i)) {
    const i = part.indexOf('=');
    if (i > 0) p[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return { ...c.fn(p), basis: BASIS };
}
