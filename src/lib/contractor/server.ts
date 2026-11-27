import 'server-only';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { compute, complianceFlags, docHash, type EstimateDoc, type EstimateResult, type Settings } from './estimating';

export type Kind = 'estimates' | 'change-orders';
export const TABLE: Record<Kind, string> = { estimates: 'contractor_estimates', 'change-orders': 'contractor_change_orders' };
export const CO_KEYS = ['project_id', 'requested_change', 'reason', 'lines', 'pricing', 'schedule_impact_days'];

export async function loadContext(projectId: string) {
  const [settings, rates, mats, meas, project] = await Promise.all([
    supabaseAdmin.from('contractor_settings').select('data').eq('id', 1).maybeSingle(),
    supabaseAdmin.from('contractor_labor_rates').select('id, role, rate, approved'),
    supabaseAdmin.from('contractor_materials').select('id, unit_cost, price_status, price_verified_date'),
    supabaseAdmin.from('contractor_measurements').select('item, source, critical').eq('project_id', projectId),
    supabaseAdmin.from('contractor_projects').select('*, contractor_customers(*)').eq('id', projectId).single(),
  ]);
  if (project.error || !project.data) throw new Error('project not found');
  return {
    settings: ((settings.data?.data as Settings & { license?: { verified?: boolean }; categories?: { name: string; installed?: boolean; regulated_trade?: boolean }[] }) || {}),
    rates: (rates.data || []).map((r) => ({ ...r, rate: Number(r.rate) })),
    mats: (mats.data || []).map((m) => ({ ...m, unit_cost: m.unit_cost === null ? null : Number(m.unit_cost) })),
    measurements: meas.data || [],
    project: project.data,
  };
}

export async function computeDoc(kind: Kind, row: Record<string, unknown>) {
  const ctx = await loadContext(row.project_id as string);
  let res: EstimateResult;
  if (kind === 'estimates') {
    res = compute(row as unknown as EstimateDoc, ctx.settings, ctx.rates, ctx.mats, ctx.measurements);
  } else {
    res = compute({ lines: row.lines as EstimateDoc['lines'], pricing: { ...(row.pricing as object), price_override: null },
      payment_schedule: [{ label: 'Change order', pct: 100 }] }, ctx.settings, ctx.rates, ctx.mats, []);
    res.blockers = res.blockers.filter((b) => !b.includes('payment schedule'));
  }
  const cat = (ctx.settings.categories || []).find((c) => c.name.toLowerCase() === String(ctx.project.category).toLowerCase());
  const compliance = complianceFlags(cat?.installed ?? true, !!cat?.regulated_trade, res.price,
    ctx.settings.license?.verified === true, ctx.project.permit_required);
  return { res, compliance, ctx };
}

export function hashOf(kind: Kind, row: Record<string, unknown>) {
  return kind === 'estimates' ? docHash(row) : docHash(row, CO_KEYS);
}

export async function logEvent(actor: string, entity: string, entityId: string, event: string, detail: object = {}) {
  await supabaseAdmin.from('contractor_events').insert({ actor, entity, entity_id: entityId, event, detail });
}
