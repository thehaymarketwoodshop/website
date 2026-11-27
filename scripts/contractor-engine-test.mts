// Parity + unit checks for src/lib/contractor (run: node scripts/contractor-engine-test.ts). No dependencies.
import { compute, docHash, scheduleAmounts } from '../src/lib/contractor/estimating.ts';
import { parseLength, fmtInches, runCalc } from '../src/lib/contractor/units.ts';
let fails = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = typeof want === 'number' ? Math.abs(Number(got) - want) < 0.006 : JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log('FAIL', name, 'got', got, 'want', want); } else console.log('ok  ', name);
};
const settings = { pricing: { target_margin: 0.3 }, tax: { mode: 'none' } };
const rates = [{ id: 'a', role: 'owner_fabrication', rate: 50, approved: true }, { id: 'b', role: 'owner_installation', rate: 50, approved: true }];
const mats = [{ id: 'M1', unit_cost: 165, price_status: 'verified', price_verified_date: '2027-01-02' },
              { id: 'M2', unit_cost: 16, price_status: 'unverified', price_verified_date: null }];
const lines: any[] = [
  { type: 'material', section: 'Cabinetry', description: 'Walnut plywood', qty: 5, unit: 'sheet', waste_pct: 0.1, material_id: 'M1', taxable: 'yes' },
  { type: 'material', section: 'Cabinetry', description: '8/4 walnut', qty: 40, unit: 'bf', waste_pct: 0.2, material_id: 'M2', taxable: 'yes' },
  { type: 'labor', section: 'Cabinetry', description: 'Fabrication', hours: 40, labor_role: 'owner_fabrication' },
  { type: 'labor', section: 'Installation', description: 'Install', customer_description: 'On-site installation', hours: 10, labor_role: 'owner_installation' },
  { type: 'disposal', section: 'Installation', description: 'Haul-away', qty: 1, unit: 'job', unit_cost: 60 },
  { type: 'material', description: 'LED lighting upgrade', qty: 1, unit: 'set', unit_cost: 180, optional: true, price_status: 'quote' }];
const sched = [{ label: 'Deposit', pct: 50 }, { label: 'Final', pct: 50 }];
const r = compute({ lines, payment_schedule: sched }, settings, rates, mats, [], new Date('2027-01-10T12:00:00'));
// Expected values produced by the Python engine (scripts/contractor/estimating.py) on the same input.
eq('materials', r.by_type.material, 1758); eq('labor', r.labor_cost, 2500); eq('direct', r.direct_cost, 4318);
eq('total_cost', r.total_cost, 4965.7); eq('price', r.price, 7410); eq('fees', r.fees, 215.19); eq('profit', r.profit, 2229.11);
eq('margin', r.margin, 0.3008); eq('sections sum', r.customer_sections.reduce((a, s) => a + s.price, 0), r.price);
eq('option', r.options[0].price, 309); eq('no blockers', r.blockers, []);
eq('labor hidden', r.customer_sections[0].items, ['Walnut plywood', '8/4 walnut']);
const m = compute({ lines: [{ type: 'other', qty: 1, unit_cost: 1000 }], payment_schedule: sched,
  pricing: { method: 'markup', markup: 0.3, overhead_pct: 0, contingency_pct: 0, fee_pct: 0, fee_fixed: 0, rounding: 0 } }, settings);
eq('markup price', m.price, 1300); eq('markup->margin', m.margin, 0.2308);
eq('tax blocker', compute({ lines, payment_schedule: sched }, { tax: { mode: 'unverified' } }, rates, mats).blockers.some((b) => b.includes('tax')), true);
eq('schedule', scheduleAmounts(sched, 1000.01).map((s) => s.amount_due), [500.01, 500]);
eq('parse 8\' 4-1/2"', parseLength('8\' 4-1/2"'), 100.5); eq('parse 100 3/16', parseLength('100 3/16'), 100.1875);
eq('parse 254 mm', parseLength('254 mm'), 10); eq('fmt', fmtInches(100.5), '8\' 4-1/2"'); eq('fmt 1/16', fmtInches(0.0625), '1/16"');
eq('fmt carry', fmtInches(11.97), '1\' 0"');
eq('lumber', runCalc('lumber_pieces', 'piece_length=21, pieces=8, stock_length=96').boards, 2);
eq('hinges', runCalc('hardware', 'door_heights=30;30;72, drawers=2').hinges, 8);
const h1 = await docHash({ lines, title: 'x' }), h2 = await docHash({ title: 'x', lines });
eq('hash stable', h1 === h2, true); eq('hash changes', h1 !== (await docHash({ lines, title: 'y' })), true);
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
