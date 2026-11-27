'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AdminShell, Card, Flag } from '@/components/admin/AdminShell';
import { Button } from '@/components/Button';
import { getSettings, insert, q, update } from '@/lib/contractor/client';
import { parseLength } from '@/lib/contractor/units';

const STATUS_TONE: Record<string, 'ok' | 'warn' | 'bad' | 'muted'> = {
  intake: 'warn', estimating: 'warn', estimate_sent: 'muted', accepted: 'ok', in_progress: 'ok', completed: 'ok', closed: 'muted', lost: 'bad', on_hold: 'muted' };

export default function ProjectsPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [leads, setLeads] = useState<any[]>([]);
  const [cats, setCats] = useState<string[]>([]);
  const [form, setForm] = useState<Record<string, string>>({ customer_id: '', category: 'Built-ins', permit_required: 'unknown' });
  const [meas, setMeas] = useState<{ item: string; value: string; source: string; critical: boolean }[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const [p, c, l, s] = await Promise.all([
      q('contractor_projects', (x) => x.select('*, contractor_customers(name)').order('created_at', { ascending: false })),
      q('contractor_customers', (x) => x.order('name')),
      q('custom_order_requests', (x) => x.in('status', ['new', 'contacted']).order('created_at', { ascending: false })),
      getSettings(),
    ]);
    setProjects(p); setCustomers(c); setLeads(l);
    setCats((s.categories || []).map((x: any) => x.name));
  }
  useEffect(() => { load().catch((e) => setMsg(e.message)); }, []);
  const set = (k: string) => (e: any) => setForm({ ...form, [k]: e.target.value });

  function fromLead(id: string) {
    const l = leads.find((x) => x.id === id);
    if (!l) return;
    setForm({ ...form, lead_id: l.id, customer_id: '', new_name: l.name, new_email: l.email, new_phone: l.phone || '', description: l.description });
  }

  async function create() {
    setBusy(true); setMsg('');
    try {
      let customerId = form.customer_id;
      if (!customerId) {
        if (!form.new_name) throw new Error('Pick a customer or enter a new customer name');
        const c = await insert('contractor_customers', { name: form.new_name, email: form.new_email || null, phone: form.new_phone || null,
          billing_address: form.new_address || null, source: form.lead_id ? 'website' : form.source || null, custom_order_request_id: form.lead_id || null });
        customerId = c.id;
      }
      if (!form.title) throw new Error('Project title is required');
      const p = await insert('contractor_projects', {
        customer_id: customerId, title: form.title, category: form.category, site_address: form.site_address || null,
        description: form.description || null, requested_completion: form.requested_completion || null,
        budget: form.budget ? Number(form.budget) : null, permit_required: form.permit_required,
        install_requirements: form.install_requirements || null, site_conditions: form.site_conditions || null,
        access_limits: form.access_limits || null, finish_requirements: form.finish_requirements || null,
        desired_materials: form.desired_materials || null, special_requests: form.special_requests || null,
        subcontractors_needed: form.subcontractors_needed || null });
      for (const m of meas.filter((x) => x.item && x.value)) {
        let inches: number | null = null;
        try { inches = parseLength(m.value); } catch { /* keep raw text */ }
        await insert('contractor_measurements', { project_id: p.id, item: m.item, value: m.value, inches, source: m.source, critical: m.critical });
      }
      if (form.lead_id) await update('custom_order_requests', form.lead_id, { status: 'contacted' }).catch(() => null);
      router.push(`/admin/projects/${p.id}`);
    } catch (e: any) { setMsg(e.message); setBusy(false); }
  }

  const missing = [!form.title && 'title', !form.site_address && 'site address', !meas.some((m) => m.critical) && 'critical measurements',
    !form.requested_completion && 'requested completion date', !form.budget && 'customer budget'].filter(Boolean);

  return (
    <AdminShell title="Projects">
      <Card title="All projects">
        {projects.length === 0 ? <p className="text-sm" style={{ color: 'var(--color-stone)' }}>No projects yet.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-left text-xs" style={{ color: 'var(--color-stone)' }}><th className="py-1 pr-2">#</th><th className="pr-2">Project</th><th className="pr-2">Customer</th><th className="pr-2">Category</th><th>Status</th></tr></thead>
            <tbody>{projects.map((p) => (
              <tr key={p.id} className="border-t" style={{ borderColor: 'var(--color-ivory-dark)' }}>
                <td className="py-2 pr-2 whitespace-nowrap">{p.number}</td>
                <td className="pr-2"><Link className="underline" href={`/admin/projects/${p.id}`}>{p.title}</Link></td>
                <td className="pr-2">{p.contractor_customers?.name}</td><td className="pr-2">{p.category}</td>
                <td><Flag tone={STATUS_TONE[p.status] || 'muted'}>{p.status.replace('_', ' ')}</Flag></td></tr>))}
            </tbody></table></div>)}
      </Card>

      <Card title="New project intake">
        <p className="text-sm mb-3" style={{ color: 'var(--color-stone)' }}>Describe it in plain words, or ask Claude to fill this in from photos, drawings, a PDF or a customer email. Photo-based sizes stay marked as estimates until you measure on site.</p>
        {leads.length > 0 && (
          <label className="block text-sm mb-3">Start from a website inquiry
            <select className="input-field mt-1" defaultValue="" onChange={(e) => fromLead(e.target.value)}>
              <option value="">—</option>{leads.map((l) => <option key={l.id} value={l.id}>{l.name}: {String(l.description).slice(0, 60)}</option>)}
            </select></label>)}
        <div className="grid sm:grid-cols-2 gap-3 text-sm">
          <label>Existing customer<select className="input-field mt-1" value={form.customer_id} onChange={set('customer_id')}>
            <option value="">New customer…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          {!form.customer_id && <>
            <label>Customer name *<input className="input-field mt-1" value={form.new_name || ''} onChange={set('new_name')} /></label>
            <label>Email<input type="email" className="input-field mt-1" value={form.new_email || ''} onChange={set('new_email')} /></label>
            <label>Phone<input className="input-field mt-1" value={form.new_phone || ''} onChange={set('new_phone')} /></label>
            <label>Billing address<input className="input-field mt-1" value={form.new_address || ''} onChange={set('new_address')} /></label>
          </>}
          <label>Project title *<input className="input-field mt-1" placeholder="12 ft walnut built-in entertainment center" value={form.title || ''} onChange={set('title')} /></label>
          <label>Category<select className="input-field mt-1" value={form.category} onChange={set('category')}>{(cats.length ? cats : ['Built-ins']).map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Project address<input className="input-field mt-1" value={form.site_address || ''} onChange={set('site_address')} /></label>
          <label>Requested completion<input type="date" className="input-field mt-1" value={form.requested_completion || ''} onChange={set('requested_completion')} /></label>
          <label>Customer budget ($)<input type="number" className="input-field mt-1" value={form.budget || ''} onChange={set('budget')} /></label>
          <label>Permit required?<select className="input-field mt-1" value={form.permit_required} onChange={set('permit_required')}><option>unknown</option><option>no</option><option>yes</option></select></label>
          {[['description', 'Project description'], ['desired_materials', 'Desired materials'], ['finish_requirements', 'Finish requirements'],
            ['install_requirements', 'Installation requirements'], ['site_conditions', 'Site conditions'], ['access_limits', 'Access limitations'],
            ['subcontractors_needed', 'Subcontractors needed'], ['special_requests', 'Special requests']].map(([k, l]) => (
            <label key={k} className="sm:col-span-2">{l}<textarea className="input-field mt-1 min-h-[64px]" value={form[k] || ''} onChange={set(k)} /></label>))}
        </div>
        <h3 className="font-semibold mt-5 mb-2 text-sm">Measurements</h3>
        <p className="text-xs mb-2" style={{ color: 'var(--color-stone)' }}>Accepts 8&apos; 4-1/2&quot;, 100 3/16, 2.4 m, 245 mm. Mark the ones the price depends on as critical. A final estimate can&apos;t be approved until critical ones are field-verified.</p>
        {meas.map((m, i) => (
          <div key={i} className="flex flex-wrap gap-2 mb-2 text-sm">
            <input className="input-field !w-40" placeholder="Wall width" value={m.item} onChange={(e) => setMeas(meas.map((x, j) => j === i ? { ...x, item: e.target.value } : x))} />
            <input className="input-field !w-32" placeholder={`120 1/4"`} value={m.value} onChange={(e) => setMeas(meas.map((x, j) => j === i ? { ...x, value: e.target.value } : x))} />
            <select className="input-field !w-44" value={m.source} onChange={(e) => setMeas(meas.map((x, j) => j === i ? { ...x, source: e.target.value } : x))}>
              <option value="customer_provided">customer provided</option><option value="photo_estimate">estimated from photo</option><option value="drawing">from drawing</option><option value="field_verified">field verified</option></select>
            <label className="flex items-center gap-1"><input type="checkbox" checked={m.critical} onChange={(e) => setMeas(meas.map((x, j) => j === i ? { ...x, critical: e.target.checked } : x))} /> critical</label>
          </div>))}
        <Button variant="secondary" size="sm" onClick={() => setMeas([...meas, { item: '', value: '', source: 'customer_provided', critical: true }])}>+ Measurement</Button>
        {missing.length > 0 && <p className="text-xs mt-4" style={{ color: '#9a6400' }}>Still missing: {missing.join(', ')}. You can save now and fill these in later.</p>}
        {msg && <p className="text-sm text-red-600 mt-2">{msg}</p>}
        <div className="mt-4"><Button onClick={create} disabled={busy}>{busy ? 'Saving…' : 'Create project'}</Button></div>
      </Card>
    </AdminShell>
  );
}
