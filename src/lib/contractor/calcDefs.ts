// Structured calculator definitions for the /admin/calculators UI.
// Inputs are normalized before compute(): lengths -> inches, areas -> square feet, percents -> fractions.
// Results are mathematical estimates, not verified construction requirements.
import { fmtInches, parseLength } from './units';

export type LengthUnit = 'ft-in' | 'in' | 'ft' | 'mm' | 'cm' | 'm';
export const LENGTH_UNITS: LengthUnit[] = ['ft-in', 'in', 'ft', 'mm', 'cm', 'm'];
export type AreaUnit = 'sq ft' | 'sq m';

export type Field =
  | { key: string; label: string; kind: 'length'; unit: LengthUnit; default?: string; help?: string }
  | { key: string; label: string; kind: 'number'; suffix?: string; default?: string; help?: string; step?: string }
  | { key: string; label: string; kind: 'percent'; default?: string; help?: string }
  | { key: string; label: string; kind: 'area'; default?: string; help?: string }
  | { key: string; label: string; kind: 'money'; default?: string; help?: string }
  | { key: string; label: string; kind: 'select'; options: { value: string; label: string }[]; default: string; help?: string };

export interface Output { key: string; label: string; unit?: string; format?: 'length' | 'int' | 'money' | 'text'; primary?: boolean }
export interface CostLine { label: string; per: string; qtyKey: string }
export interface CalcDef {
  id: string; name: string; group: string; blurb: string; fields: Field[]; outputs: Output[]; cost?: CostLine[];
  compute: (v: Record<string, number | string>) => Record<string, number | string> | null; note?: string;
}

const MM = 25.4;
const inchesFromLength = (a: string, b: string, unit: LengthUnit): number | null => {
  const t = (s: string) => (s || '').trim();
  if (unit === 'ft-in') {
    if (!t(a) && !t(b)) return null;
    const ft = t(a) ? parseLength(t(a) + "'") : 0;
    const inch = t(b) ? parseLength(t(b)) : 0;
    return ft + inch;
  }
  if (!t(a)) return null;
  if (unit === 'in') return parseLength(t(a));
  const n = parseLength(t(a)); // fractions allowed in any unit
  return { ft: n * 12, mm: n / MM, cm: (n * 10) / MM, m: (n * 1000) / MM }[unit] ?? n;
};
export { inchesFromLength };

const req = (...xs: (number | string | undefined)[]) => xs.every((x) => typeof x === 'number' && Number.isFinite(x) && x > 0);
const up = (x: number) => Math.ceil(x - 1e-9);
const round = (x: number, d = 2) => { const y = Number(x.toPrecision(12)); return Number(Math.round(Number(y + 'e' + d)) + 'e-' + d); }; // 6.324999.. -> 6.33
const W = (v: Record<string, number | string>) => 1 + (Number(v.waste) || 0);

export const CALCS: CalcDef[] = [
  { id: 'convert', name: 'Measurement converter', group: 'Basics', blurb: 'Convert between feet-inches, fractions and metric.',
    fields: [{ key: 'len', label: 'Measurement', kind: 'length', unit: 'ft-in' }],
    outputs: [{ key: 'ftin', label: 'Feet & inches', format: 'text', primary: true }, { key: 'inches', label: 'Inches', unit: 'in' },
      { key: 'mm', label: 'Millimeters', unit: 'mm' }, { key: 'm', label: 'Meters', unit: 'm' }],
    compute: (v) => req(v.len) ? { ftin: fmtInches(v.len as number), inches: round(v.len as number, 4), mm: round((v.len as number) * MM, 1), m: round((v.len as number) * MM / 1000, 4) } : null },

  { id: 'board_feet', name: 'Board feet', group: 'Lumber', blurb: 'Hardwood volume for pricing rough or surfaced lumber.',
    fields: [{ key: 'qty', label: 'Number of boards', kind: 'number', default: '1' },
      { key: 't', label: 'Thickness', kind: 'length', unit: 'in', help: 'Use the nominal thickness you buy: 4/4 = 1", 8/4 = 2".' },
      { key: 'w', label: 'Width', kind: 'length', unit: 'in' }, { key: 'l', label: 'Length', kind: 'length', unit: 'ft-in' },
      { key: 'waste', label: 'Waste allowance', kind: 'percent', default: '15', help: 'Extra for defects, planing and cut-offs.' }],
    outputs: [{ key: 'total', label: 'Total', unit: 'board feet', primary: true }, { key: 'net', label: 'Before waste', unit: 'board feet' }],
    cost: [{ label: 'Price', per: 'board foot', qtyKey: 'total' }],
    compute: (v) => { if (!req(v.qty, v.t, v.w, v.l)) return null; const net = (v.qty as number) * (v.t as number) * (v.w as number) * (v.l as number) / 144;
      return { net: round(net), total: round(net * W(v)) }; } },

  { id: 'lumber', name: 'Lumber cut list', group: 'Lumber', blurb: 'How many stock boards you need to cut a set of pieces.',
    fields: [{ key: 'pieces', label: 'Pieces needed', kind: 'number', default: '1' }, { key: 'p', label: 'Piece length', kind: 'length', unit: 'ft-in' },
      { key: 's', label: 'Stock board length', kind: 'length', unit: 'ft-in', default: "8|" }, { key: 'k', label: 'Saw kerf', kind: 'length', unit: 'in', default: '1/8' },
      { key: 'waste', label: 'Spare pieces', kind: 'percent', default: '0' }],
    outputs: [{ key: 'boards', label: 'Boards to buy', unit: 'boards', format: 'int', primary: true }, { key: 'per', label: 'Pieces per board', format: 'int' },
      { key: 'offcut', label: 'Offcut per board', format: 'length' }],
    cost: [{ label: 'Price', per: 'board', qtyKey: 'boards' }],
    compute: (v) => { if (!req(v.pieces, v.p, v.s) || (v.p as number) > (v.s as number)) return null; const k = Number(v.k) || 0;
      const per = Math.floor(((v.s as number) + k) / ((v.p as number) + k));
      return { per, boards: up(up((v.pieces as number) * W(v)) / per), offcut: (v.s as number) - per * (v.p as number) - (per - 1) * k }; } },

  { id: 'linear', name: 'Linear feet', group: 'Lumber', blurb: 'Total run of edging, face frame, shelving or similar.',
    fields: [{ key: 'qty', label: 'Number of pieces', kind: 'number', default: '1' }, { key: 'l', label: 'Length of each', kind: 'length', unit: 'ft-in' },
      { key: 'waste', label: 'Waste allowance', kind: 'percent', default: '10' }],
    outputs: [{ key: 'total', label: 'Total', unit: 'linear feet', primary: true }, { key: 'net', label: 'Before waste', unit: 'linear feet' }],
    cost: [{ label: 'Price', per: 'linear foot', qtyKey: 'total' }],
    compute: (v) => { if (!req(v.qty, v.l)) return null; const net = (v.qty as number) * (v.l as number) / 12; return { net: round(net), total: round(net * W(v)) }; } },

  { id: 'sheet', name: 'Plywood & sheet goods', group: 'Sheet goods', blurb: 'Sheets of plywood, MDF or panel by area.',
    fields: [{ key: 'area', label: 'Area needed', kind: 'area', help: 'Add up all parts. A cut list may need more.' },
      { key: 'sw', label: 'Sheet width', kind: 'length', unit: 'ft-in', default: '4|' }, { key: 'sl', label: 'Sheet length', kind: 'length', unit: 'ft-in', default: '8|' },
      { key: 'waste', label: 'Waste allowance', kind: 'percent', default: '15' }],
    outputs: [{ key: 'sheets', label: 'Sheets', unit: 'sheets', format: 'int', primary: true }, { key: 'exact', label: 'Exact', unit: 'sheets' }],
    cost: [{ label: 'Price', per: 'sheet', qtyKey: 'sheets' }],
    compute: (v) => { if (!req(v.area, v.sw, v.sl)) return null; const exact = (v.area as number) * W(v) / ((v.sw as number) * (v.sl as number) / 144);
      return { exact: round(exact), sheets: up(exact) }; } },

  { id: 'cabinet', name: 'Cabinet box parts', group: 'Sheet goods', blurb: 'Carcass parts and sheets for simple cabinet boxes.',
    fields: [{ key: 'qty', label: 'Number of boxes', kind: 'number', default: '1' }, { key: 'w', label: 'Width', kind: 'length', unit: 'in' },
      { key: 'h', label: 'Height', kind: 'length', unit: 'in' }, { key: 'd', label: 'Depth', kind: 'length', unit: 'in' },
      { key: 'sh', label: 'Shelves per box', kind: 'number', default: '1' }, { key: 'pt', label: 'Panel thickness', kind: 'length', unit: 'in', default: '3/4' },
      { key: 'bt', label: 'Back thickness', kind: 'length', unit: 'in', default: '1/4' }, { key: 'waste', label: 'Waste allowance', kind: 'percent', default: '15' }],
    outputs: [{ key: 'panel', label: 'Panel sheets (4x8)', unit: 'sheets', format: 'int', primary: true }, { key: 'back', label: 'Back sheets (4x8)', unit: 'sheets', format: 'int' },
      { key: 'ff', label: 'Face frame stock', unit: 'linear feet' }, { key: 'parts', label: 'Cut list', format: 'text' }],
    cost: [{ label: 'Panel price', per: 'sheet', qtyKey: 'panel' }, { label: 'Back price', per: 'sheet', qtyKey: 'back' }],
    note: 'Simplified carcass: add doors, toe kicks and joinery allowances.',
    compute: (v) => { if (!req(v.qty, v.w, v.h, v.d)) return null; const q = v.qty as number, Wd = v.w as number, H = v.h as number, D = v.d as number, t = Number(v.pt) || 0.75, b = Number(v.bt) || 0.25, sh = Number(v.sh) || 0;
      const inner = Wd - 2 * t; const area = (2 * H * D + 2 * inner * D + sh * inner * (D - b)) * q / 144;
      const parts = [`${2 * q} sides ${fmtInches(H)} x ${fmtInches(D)}`, `${2 * q} top/bottom ${fmtInches(inner)} x ${fmtInches(D)}`,
        ...(sh ? [`${sh * q} shelves ${fmtInches(inner)} x ${fmtInches(D - b)}`] : []), `${q} backs ${fmtInches(H)} x ${fmtInches(Wd)}`].join(' · ');
      return { panel: up(area * W(v) / 32), back: up(Wd * H * q / 144 * W(v) / 32), ff: round((2 * H + 2 * Wd) * q / 12), parts }; } },

  { id: 'area', name: 'Square footage', group: 'Surfaces', blurb: 'Area of a wall, floor, countertop or panel.',
    fields: [{ key: 'l', label: 'Length', kind: 'length', unit: 'ft-in' }, { key: 'w', label: 'Width', kind: 'length', unit: 'ft-in' },
      { key: 'qty', label: 'How many', kind: 'number', default: '1' }, { key: 'deduct', label: 'Subtract openings', kind: 'area', default: '0' },
      { key: 'waste', label: 'Waste allowance', kind: 'percent', default: '0' }],
    outputs: [{ key: 'total', label: 'Total', unit: 'sq ft', primary: true }, { key: 'net', label: 'Before waste', unit: 'sq ft' }],
    cost: [{ label: 'Price', per: 'sq ft', qtyKey: 'total' }],
    compute: (v) => { if (!req(v.l, v.w, v.qty)) return null; const net = (v.l as number) * (v.w as number) / 144 * (v.qty as number) - (Number(v.deduct) || 0);
      return { net: round(net), total: round(net * W(v)) }; } },

  { id: 'flooring', name: 'Flooring', group: 'Surfaces', blurb: 'Floor area with waste, and boxes to buy.',
    fields: [{ key: 'l', label: 'Room length', kind: 'length', unit: 'ft-in' }, { key: 'w', label: 'Room width', kind: 'length', unit: 'ft-in' },
      { key: 'box', label: 'Coverage per box', kind: 'area', help: 'Printed on the box (sq ft).' }, { key: 'waste', label: 'Waste allowance', kind: 'percent', default: '10' }],
    outputs: [{ key: 'boxes', label: 'Boxes', unit: 'boxes', format: 'int', primary: true }, { key: 'total', label: 'Area with waste', unit: 'sq ft' }],
    cost: [{ label: 'Price', per: 'box', qtyKey: 'boxes' }],
    compute: (v) => { if (!req(v.l, v.w)) return null; const total = (v.l as number) * (v.w as number) / 144 * W(v);
      return { total: round(total), boxes: req(v.box) ? up(total / (v.box as number)) : '—' }; } },

  { id: 'drywall', name: 'Drywall', group: 'Surfaces', blurb: 'Sheets for walls and ceiling.',
    fields: [{ key: 'run', label: 'Total wall length', kind: 'length', unit: 'ft-in', help: 'Add up every wall.' }, { key: 'h', label: 'Wall height', kind: 'length', unit: 'ft-in', default: '8|' },
      { key: 'ceiling', label: 'Ceiling area', kind: 'area', default: '0' }, { key: 'open', label: 'Doors & windows', kind: 'area', default: '0' },
      { key: 'size', label: 'Sheet size', kind: 'select', default: '32', options: [{ value: '32', label: "4' x 8'" }, { value: '40', label: "4' x 10'" }, { value: '48', label: "4' x 12'" }] },
      { key: 'waste', label: 'Waste allowance', kind: 'percent', default: '10' }],
    outputs: [{ key: 'sheets', label: 'Sheets', unit: 'sheets', format: 'int', primary: true }, { key: 'area', label: 'Net area', unit: 'sq ft' }],
    cost: [{ label: 'Price', per: 'sheet', qtyKey: 'sheets' }],
    compute: (v) => { if (!req(v.run, v.h)) return null; const area = (v.run as number) * (v.h as number) / 144 + (Number(v.ceiling) || 0) - (Number(v.open) || 0);
      return { area: round(area), sheets: up(area * W(v) / Number(v.size || 32)) }; } },

  { id: 'paint', name: 'Paint & finish', group: 'Surfaces', blurb: 'Gallons for walls, or finish for a piece.',
    fields: [{ key: 'area', label: 'Area to cover', kind: 'area' }, { key: 'coats', label: 'Coats', kind: 'number', default: '2' },
      { key: 'cov', label: 'Coverage per gallon', kind: 'number', suffix: 'sq ft', default: '350', help: 'Use the number on the product label.' },
      { key: 'waste', label: 'Extra', kind: 'percent', default: '5' }],
    outputs: [{ key: 'gal', label: 'Gallons', unit: 'gallons', format: 'int', primary: true }, { key: 'exact', label: 'Exact', unit: 'gallons' }],
    cost: [{ label: 'Price', per: 'gallon', qtyKey: 'gal' }],
    compute: (v) => { if (!req(v.area, v.coats, v.cov)) return null; const exact = (v.area as number) * (v.coats as number) / (v.cov as number) * W(v);
      return { exact: round(exact), gal: up(exact) }; } },

  { id: 'trim', name: 'Trim & molding', group: 'Finish carpentry', blurb: 'Stock pieces for baseboard, casing or crown.',
    fields: [{ key: 'run', label: 'Total run', kind: 'length', unit: 'ft-in' }, { key: 's', label: 'Stock length', kind: 'length', unit: 'ft-in', default: '8|' },
      { key: 'waste', label: 'Waste allowance', kind: 'percent', default: '10', help: 'Use 15% or more for lots of corners.' }],
    outputs: [{ key: 'pieces', label: 'Pieces', unit: 'pieces', format: 'int', primary: true }, { key: 'lf', label: 'Run with waste', unit: 'linear feet' }],
    cost: [{ label: 'Price', per: 'piece', qtyKey: 'pieces' }],
    compute: (v) => { if (!req(v.run, v.s)) return null; const lf = (v.run as number) / 12 * W(v); return { lf: round(lf), pieces: up(lf / ((v.s as number) / 12)) }; } },

  { id: 'hardware', name: 'Cabinet hardware', group: 'Finish carpentry', blurb: 'Hinges, pulls and slides for a set of cabinets.',
    fields: [{ key: 'doors', label: 'Doors', kind: 'number', default: '0' }, { key: 'dh', label: 'Door height', kind: 'length', unit: 'in' },
      { key: 'drawers', label: 'Drawers', kind: 'number', default: '0' }, { key: 'ppd', label: 'Pulls per door/drawer', kind: 'number', default: '1' }],
    outputs: [{ key: 'hinges', label: 'Hinges', unit: 'hinges', format: 'int', primary: true }, { key: 'pulls', label: 'Pulls / knobs', unit: 'pulls', format: 'int' },
      { key: 'slides', label: 'Drawer slides', unit: 'pairs', format: 'int' }],
    cost: [{ label: 'Hinge price', per: 'hinge', qtyKey: 'hinges' }, { label: 'Pull price', per: 'pull', qtyKey: 'pulls' }, { label: 'Slide price', per: 'pair', qtyKey: 'slides' }],
    note: 'Hinge rule of thumb: 2 up to 40", 3 up to 60", 4 up to 80". Check the hinge maker.',
    compute: (v) => { const doors = Number(v.doors) || 0, drawers = Number(v.drawers) || 0; if (!doors && !drawers) return null; const h = Number(v.dh) || 30;
      const per = h <= 40 ? 2 : h <= 60 ? 3 : h <= 80 ? 4 : 5; const ppd = Number(v.ppd) || 1;
      return { hinges: doors * per, pulls: (doors + drawers) * ppd, slides: drawers }; } },

  { id: 'concrete', name: 'Concrete', group: 'Site work', blurb: 'Volume and bags for a pad, slab or footing.',
    fields: [{ key: 'l', label: 'Length', kind: 'length', unit: 'ft-in' }, { key: 'w', label: 'Width', kind: 'length', unit: 'ft-in' },
      { key: 't', label: 'Thickness', kind: 'length', unit: 'in', default: '4' },
      { key: 'bag', label: 'Bag size', kind: 'select', default: '0.6', options: [{ value: '0.3', label: '40 lb (0.30 cu ft)' }, { value: '0.45', label: '60 lb (0.45 cu ft)' }, { value: '0.6', label: '80 lb (0.60 cu ft)' }] },
      { key: 'waste', label: 'Waste allowance', kind: 'percent', default: '10' }],
    outputs: [{ key: 'bags', label: 'Bags', unit: 'bags', format: 'int', primary: true }, { key: 'yd', label: 'Volume', unit: 'cu yd' }, { key: 'ft3', label: 'Volume', unit: 'cu ft' }],
    cost: [{ label: 'Price', per: 'bag', qtyKey: 'bags' }],
    note: 'Bag yields are typical. Check the label. Slab and footing design must follow code or an engineer.',
    compute: (v) => { if (!req(v.l, v.w, v.t)) return null; const ft3 = (v.l as number) * (v.w as number) * (v.t as number) / 1728 * W(v);
      return { ft3: round(ft3), yd: round(ft3 / 27, 3), bags: up(ft3 / Number(v.bag || 0.6)) }; } },

  { id: 'volume', name: 'Volume', group: 'Site work', blurb: 'Cubic feet and yards for fill, mulch or gravel.',
    fields: [{ key: 'l', label: 'Length', kind: 'length', unit: 'ft-in' }, { key: 'w', label: 'Width', kind: 'length', unit: 'ft-in' }, { key: 'd', label: 'Depth', kind: 'length', unit: 'in' }],
    outputs: [{ key: 'yd', label: 'Volume', unit: 'cu yd', primary: true }, { key: 'ft3', label: 'Volume', unit: 'cu ft' }],
    cost: [{ label: 'Price', per: 'cu yd', qtyKey: 'yd' }],
    compute: (v) => { if (!req(v.l, v.w, v.d)) return null; const ft3 = (v.l as number) * (v.w as number) * (v.d as number) / 1728; return { ft3: round(ft3), yd: round(ft3 / 27, 3) }; } },

  { id: 'labor', name: 'Labor hours', group: 'Pricing', blurb: 'Hours from a production rate, plus labor cost.',
    fields: [{ key: 'units', label: 'Units of work', kind: 'number', help: 'Boxes, shelves, linear feet: anything you track.' },
      { key: 'rate', label: 'Units per hour', kind: 'number', step: 'any' }, { key: 'setup', label: 'Setup & cleanup', kind: 'number', suffix: 'hours', default: '0' },
      { key: 'waste', label: 'Contingency', kind: 'percent', default: '10' }],
    outputs: [{ key: 'hours', label: 'Total', unit: 'hours', primary: true }],
    cost: [{ label: 'Labor rate', per: 'hour', qtyKey: 'hours' }],
    compute: (v) => req(v.units, v.rate) ? { hours: round(((v.units as number) / (v.rate as number) + (Number(v.setup) || 0)) * W(v)) } : null },

  { id: 'sub', name: 'Subcontractor', group: 'Pricing', blurb: 'Your price for a sub\'s written quote.',
    fields: [{ key: 'quote', label: 'Subcontractor quote', kind: 'money' }, { key: 'markup', label: 'Your markup', kind: 'percent', default: '10' }],
    outputs: [{ key: 'price', label: 'Price to customer', format: 'money', primary: true }, { key: 'gain', label: 'Your share', format: 'money' }],
    compute: (v) => req(v.quote) ? { price: round((v.quote as number) * (1 + (Number(v.markup) || 0))), gain: round((v.quote as number) * (Number(v.markup) || 0)) } : null },
];

/** Normalize raw form state into numbers for compute(). Returns {values, error}. */
export function normalize(def: CalcDef, raw: Record<string, { a: string; b?: string; unit?: string }>) {
  const v: Record<string, number | string> = {};
  for (const f of def.fields) {
    const r = raw[f.key] || { a: '' };
    try {
      if (f.kind === 'length') { const x = inchesFromLength(r.a, r.b || '', (r.unit as LengthUnit) || f.unit); if (x !== null) v[f.key] = x; }
      else if (f.kind === 'area') { if (r.a.trim()) { const n = parseLength(r.a); v[f.key] = r.unit === 'sq m' ? n * 10.7639 : n; } }
      else if (f.kind === 'percent') { if (r.a.trim()) v[f.key] = Number(r.a) / 100; }
      else if (f.kind === 'select') v[f.key] = r.a || f.default;
      else if (r.a.trim()) v[f.key] = parseLength(r.a); // plain numbers, also accepts fractions
    } catch { return { values: v, error: `Check "${f.label}"` }; }
  }
  return { values: v, error: '' };
}
