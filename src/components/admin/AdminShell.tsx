'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { supabase, checkIsAdmin } from '@/lib/supabaseClient';

const NAV = [
  ['/admin/business', 'Dashboard'], ['/admin/projects', 'Projects'], ['/admin/invoices', 'Invoices'],
  ['/admin/pricing', 'Prices & rates'], ['/admin/calculators', 'Calculators'],
];

/** Gate + navigation for Business OS pages. Same login as /admin (magic link + admin_allowlist). */
export function AdminShell({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  const [state, setState] = useState<'loading' | 'out' | 'denied' | 'ok'>('loading');
  const path = usePathname();
  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getUser();
      if (!data.user) return setState('out');
      setState((await checkIsAdmin()) ? 'ok' : 'denied');
    })();
  }, []);
  if (state === 'loading')
    return <div className="min-h-screen flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin" style={{ color: 'var(--color-oak)' }} /></div>;
  if (state !== 'ok')
    return (
      <div className="min-h-screen pt-32 pb-20 container-narrow">
        <h1 className="heading-section mb-2">{state === 'out' ? 'Sign in required' : 'Access denied'}</h1>
        <p className="body-regular mb-6">{state === 'out' ? 'Sign in on the admin page first.' : 'This email is not on the admin allowlist.'}</p>
        <Link href="/admin" className="btn-primary inline-flex">Go to admin sign-in</Link>
      </div>
    );
  return (
    <div className="min-h-screen pt-24 sm:pt-32 pb-24 container-wide">
      <nav className="flex gap-1 overflow-x-auto pb-2 mb-4 -mx-1 text-sm" aria-label="Business OS">
        {NAV.map(([href, label]) => (
          <Link key={href} href={href}
            className={`px-3 py-1.5 rounded-full whitespace-nowrap border ${path?.startsWith(href) ? 'font-semibold' : ''}`}
            style={{ borderColor: 'var(--color-ivory-dark)', background: path?.startsWith(href) ? 'var(--color-ivory-dark)' : 'transparent', color: 'var(--color-charcoal)' }}>
            {label}
          </Link>
        ))}
      </nav>
      <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
        <h1 className="heading-section">{title}</h1>
        {actions}
      </div>
      {children}
    </div>
  );
}

export function Card({ title, children, className = '' }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`card p-4 sm:p-6 mb-4 min-w-0 ${className}`}>
      {title && <h2 className="text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: 'var(--color-stone)' }}>{title}</h2>}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs" style={{ color: 'var(--color-stone)' }}>{label}</div>
      <div className="text-xl sm:text-2xl font-semibold tabular-nums" style={{ color: 'var(--color-charcoal)' }}>{value}</div>
      {sub && <div className="text-xs" style={{ color: 'var(--color-stone)' }}>{sub}</div>}
    </div>
  );
}

export function Flag({ tone, children }: { tone: 'bad' | 'warn' | 'ok' | 'muted'; children: ReactNode }) {
  const c = { bad: '#b42318', warn: '#9a6400', ok: '#0f7b3d', muted: 'var(--color-stone)' }[tone];
  return <span className="text-[11px] px-1.5 py-0.5 rounded border whitespace-nowrap" style={{ color: c, borderColor: c }}>{children}</span>;
}
