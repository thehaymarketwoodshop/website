'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AdminShell, Card, Flag, Stat } from '@/components/admin/AdminShell';
import { money, pct, q } from '@/lib/contractor/client';

type Kpis = { generated_at: string; data: any } | null;

export default function BusinessDashboard() {
  const [kpi, setKpi] = useState<Kpis>(null);
  const [live, setLive] = useState<any>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const year = new Date().getFullYear();
        const [k, invoices, leads, projects, estimates, cos] = await Promise.all([
          q('business_kpis', (x) => x.eq('id', 'latest')),
          q('invoices', (x) => x.neq('status', 'void').order('created_at', { ascending: false })),
          q('custom_order_requests', (x) => x.order('created_at', { ascending: false }).limit(20)),
          q('contractor_projects'), q('contractor_estimates'), q('contractor_change_orders'),
        ]);
        setKpi((k[0] as any) || null);
        const collected = (inv: any) => inv.status === 'paid' ? inv.total_cents
          : inv.deposit_paid_at && inv.deposit_percent ? Math.round(inv.total_cents * inv.deposit_percent / 100) : 0;
        const open = invoices.filter((i: any) => ['sent', 'viewed', 'signed', 'deposit_paid'].includes(i.status));
        setLive({
          newLeads: leads.filter((l: any) => l.status === 'new'),
          awaitingSignature: open.filter((i: any) => ['sent', 'viewed'].includes(i.status)),
          awaitingDeposit: open.filter((i: any) => i.status === 'signed'),
          awaitingBalance: open.filter((i: any) => i.status === 'deposit_paid'),
          outstandingCents: open.reduce((a: number, i: any) => a + i.total_cents - collected(i), 0),
          collectedYearCents: invoices.filter((i: any) => (i.paid_at || i.deposit_paid_at || '').startsWith(String(year)))
            .reduce((a: number, i: any) => a + collected(i), 0),
          overdue: open.filter((i: any) => i.due_date < new Date().toISOString().slice(0, 10)),
          activeProjects: projects.filter((p: any) => ['accepted', 'in_progress'].includes(p.status)),
          needApproval: estimates.filter((e: any) => e.status === 'draft').length + cos.filter((c: any) => c.status === 'draft').length,
          approvedNotInvoiced: estimates.filter((e: any) => e.status === 'approved' && !e.invoice_id),
        });
      } catch (e: any) { setErr(e.message); }
    })();
  }, []);

  const d = kpi?.data;
  const f = d?.financial;
  const stale = kpi ? (Date.now() - new Date(kpi.generated_at).getTime()) / 86400000 : null;

  return (
    <AdminShell title="Business dashboard">
      {err && <Card><p className="text-red-600 text-sm">{err}. Has the Business OS SQL migration been run?</p></Card>}

      <Card title="Today">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <Stat label="New website inquiries" value={live?.newLeads.length ?? '…'} sub="custom order form" />
          <Stat label="Waiting for your approval" value={(d?.pending_approvals?.length ?? 0) + (live?.needApproval ?? 0)} sub="queue + draft estimates" />
          <Stat label="Overdue invoices" value={live?.overdue.length ?? '…'} />
          <Stat label="Active projects" value={live?.activeProjects.length ?? '…'} />
        </div>
        {live?.newLeads.length > 0 && (
          <ul className="mt-4 text-sm space-y-1">
            {live.newLeads.slice(0, 5).map((l: any) => (
              <li key={l.id} className="flex gap-2 items-start"><Flag tone="warn">new</Flag>
                <span className="min-w-0"><b>{l.name}</b>: {String(l.description).slice(0, 110)}{String(l.description).length > 110 ? '…' : ''}</span></li>
            ))}
            <li><Link className="underline" href="/admin/projects">Turn an inquiry into a project →</Link></li>
          </ul>
        )}
      </Card>

      <Card title={`2027 revenue goal${kpi ? ` · ledger as of ${new Date(kpi.generated_at).toLocaleDateString()}` : ''}`}>
        {!f ? <p className="text-sm" style={{ color: 'var(--color-stone)' }}>No KPI snapshot yet. On the Mac run <code>python3 scripts/agency.py sync push</code>.</p> : (
          <>
            {stale !== null && stale > 8 && <p className="text-xs mb-2"><Flag tone="warn">snapshot {Math.round(stale)} days old</Flag></p>}
            {d.is_sample && <p className="mb-2"><Flag tone="bad">SAMPLE DATA</Flag></p>}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4">
              <Stat label="Revenue (cash)" value={money(f.revenue)} sub={`${pct(f.pct_of_goal)} of ${money(f.annual_goal)}`} />
              <Stat label="Target to date" value={money(f.target_to_date)} />
              <Stat label="Net profit" value={money(f.net_profit)} sub="before paying you" />
              <Stat label="Net after your labor" value={money(f.net_after_owner_labor)} />
            </div>
            <div className="h-2 rounded-full overflow-hidden mb-4" style={{ background: 'var(--color-ivory-dark)' }}>
              <div className="h-full" style={{ width: `${Math.min(100, (f.pct_of_goal || 0) * 100)}%`, background: 'var(--color-walnut)' }} />
            </div>
            <div className="flex items-end gap-1 h-28" aria-label="Monthly revenue vs target">
              {f.monthly.map((m: any) => {
                const max = Math.max(...f.monthly.map((x: any) => Math.max(x.target, x.revenue)), 1);
                return (
                  <div key={m.month} className="flex-1 flex flex-col items-center gap-1 min-w-0" title={`${m.month}: ${money(m.revenue)} of ${money(m.target)}`}>
                    <div className="w-full relative" style={{ height: 88 }}>
                      <div className="absolute bottom-0 w-full rounded-t" style={{ height: `${(m.target / max) * 88}px`, border: '1px dashed var(--color-stone)' }} />
                      <div className="absolute bottom-0 w-full rounded-t" style={{ height: `${(m.revenue / max) * 88}px`, background: 'var(--color-walnut)' }} />
                    </div>
                    <span className="text-[10px]" style={{ color: 'var(--color-stone)' }}>{m.month.slice(5)}</span>
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] mt-1" style={{ color: 'var(--color-stone)' }}>Solid bars: cash collected. Dashed outline: monthly target.</p>
          </>
        )}
      </Card>

      <div className="grid sm:grid-cols-2 gap-4">
        <Card title="Money in (website invoices, live)">
          <div className="grid grid-cols-2 gap-4">
            <Stat label="Outstanding" value={live ? money(live.outstandingCents / 100) : '…'} />
            <Stat label="Collected this year" value={live ? money(live.collectedYearCents / 100) : '…'} sub="included in the goal after sync" />
            <Stat label="Awaiting signature" value={live?.awaitingSignature.length ?? '…'} />
            <Stat label="Signed, deposit due" value={live?.awaitingDeposit.length ?? '…'} />
            <Stat label="Balance due" value={live?.awaitingBalance.length ?? '…'} />
            <Stat label="Approved, not invoiced" value={live?.approvedNotInvoiced.length ?? '…'} />
          </div>
          <Link className="underline text-sm mt-3 inline-block" href="/admin/invoices">Open invoices →</Link>
        </Card>

        <Card title="This week's three priorities">
          {d?.priorities?.length ? (
            <ol className="text-sm space-y-2 list-decimal pl-5">
              {d.priorities.map((p: any, i: number) => (
                <li key={i}><b>{p.action}</b>{p.status === 'done' && <> <Flag tone="ok">done</Flag></>}
                  {p.metric && <div className="text-xs" style={{ color: 'var(--color-stone)' }}>Measure: {p.metric}</div>}</li>
              ))}
            </ol>
          ) : <p className="text-sm" style={{ color: 'var(--color-stone)' }}>Set by the weekly review.</p>}
        </Card>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <Card title="Decisions waiting on you">
          {d?.pending_approvals?.length ? (
            <ul className="text-sm space-y-2">
              {d.pending_approvals.map((a: any) => (
                <li key={a.id}><Flag tone="warn">{a.id}</Flag> {a.action}
                  <div className="text-xs" style={{ color: 'var(--color-stone)' }}>{a.decision_needed}</div></li>
              ))}
            </ul>
          ) : <p className="text-sm" style={{ color: 'var(--color-stone)' }}>None in the snapshot.</p>}
          <p className="text-xs mt-3" style={{ color: 'var(--color-stone)' }}>Approve by telling Claude (&quot;approve AP003&quot;). Draft estimates are approved on their own page.</p>
        </Card>

        <Card title="Audience & content">
          <div className="grid grid-cols-2 gap-4">
            <Stat label="Instagram followers" value={d?.instagram?.latest_followers ?? '—'} sub={d?.instagram?.latest_week ? `as of ${d.instagram.latest_week}` : ''} />
            <Stat label="Posts published" value={d?.content?.published ?? '—'} sub={`${d?.content?.planned ?? 0} planned`} />
            <Stat label="Open leads" value={d?.pipeline?.open_count ?? '—'} sub={d ? money(d.pipeline.open_value) : ''} />
            <Stat label="Quote acceptance" value={pct(d?.pipeline?.quote_acceptance_rate)} />
          </div>
          {d?.trends?.actionable?.length > 0 && (
            <ul className="text-xs mt-3 space-y-1">
              {d.trends.actionable.slice(0, 3).map((t: any) => <li key={t.id}><Flag tone="muted">{t.lifecycle}</Flag> {t.title}</li>)}
            </ul>
          )}
        </Card>
      </div>
    </AdminShell>
  );
}
