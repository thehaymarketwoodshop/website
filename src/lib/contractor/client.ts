'use client';
// Browser-side helpers for Business OS pages. Reads/writes go through Supabase with the signed-in
// admin's session (RLS: admin_allowlist). Approvals and invoice conversion go through server routes.
import { supabase } from '@/lib/supabaseClient';

export const money = (v: number | null | undefined) =>
  v === null || v === undefined || Number.isNaN(v) ? '—' : (v < 0 ? '−$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : (v * 100).toFixed(1) + '%');
export const today = () => new Date().toISOString().slice(0, 10);

export async function q<T = Record<string, any>>(table: string, build?: (x: any) => any): Promise<T[]> {
  let query: any = supabase.from(table).select('*');
  if (build) query = build(query);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data || []) as T[];
}

export async function insert(table: string, row: Record<string, unknown>) {
  const { data, error } = await supabase.from(table).insert(row).select().single();
  if (error) throw new Error(error.message);
  return data;
}

export async function update(table: string, id: string | number, patch: Record<string, unknown>) {
  const { data, error } = await supabase.from(table).update(patch).eq('id', id).select().single();
  if (error) throw new Error(error.message);
  return data;
}

export async function remove(table: string, id: string) {
  const { error } = await supabase.from(table).delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** Calls an admin API route with the session bearer token (requireAdmin on the server). */
export async function adminPost(path: string, body: unknown = {}) {
  const { data } = await supabase.auth.getSession();
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` },
    body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: 'Bad response' }));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

export async function getSettings() {
  const { data } = await supabase.from('contractor_settings').select('data').eq('id', 1).maybeSingle();
  return (data?.data || {}) as Record<string, any>;
}
