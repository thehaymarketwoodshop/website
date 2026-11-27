'use client';

import { useState } from 'react';
import { AdminShell, Card } from '@/components/admin/AdminShell';
import { Button } from '@/components/Button';
import { CALCULATORS, fmtInches, parseLength, runCalc } from '@/lib/contractor/units';

export default function CalculatorsPage() {
  const [name, setName] = useState('board_feet');
  const [input, setInput] = useState(CALCULATORS.board_feet.example);
  const [out, setOut] = useState<Record<string, unknown> | null>(null);
  const [err, setErr] = useState('');
  const [conv, setConv] = useState('');

  let parsed = '';
  try { if (conv) { const v = parseLength(conv); parsed = `${v.toFixed(4)} in · ${fmtInches(v)} · ${(v * 25.4).toFixed(1)} mm`; } } catch { parsed = 'cannot parse'; }

  return (
    <AdminShell title="Construction calculators">
      <Card title="Measurement converter">
        <input className="input-field" placeholder={`8' 4-1/2"  ·  100 3/16  ·  2.4 m  ·  245 mm`} value={conv} onChange={(e) => setConv(e.target.value)} />
        {conv && <p className="text-sm mt-2 tabular-nums">{parsed}</p>}
      </Card>
      <Card title="Calculator">
        <div className="grid sm:grid-cols-3 gap-2 text-sm">
          <select className="input-field" value={name} onChange={(e) => { setName(e.target.value); setInput(CALCULATORS[e.target.value].example); setOut(null); }}>
            {Object.entries(CALCULATORS).map(([k, c]) => <option key={k} value={k}>{c.label}</option>)}</select>
          <input className="input-field sm:col-span-2" value={input} onChange={(e) => setInput(e.target.value)} />
        </div>
        <div className="mt-3"><Button size="sm" onClick={() => { setErr(''); try { setOut(runCalc(name, input)); } catch (e: any) { setErr(e.message); setOut(null); } }}>Calculate</Button></div>
        {err && <p className="text-sm text-red-600 mt-2">{err}</p>}
        {out && <table className="w-full text-sm mt-3"><tbody>{Object.entries(out).map(([k, v]) => (
          <tr key={k} className="border-t" style={{ borderColor: 'var(--color-ivory-dark)' }}><td className="py-1 pr-3" style={{ color: 'var(--color-stone)' }}>{k.replace(/_/g, ' ')}</td><td className="tabular-nums">{String(v)}</td></tr>))}</tbody></table>}
        <p className="text-[11px] mt-3" style={{ color: 'var(--color-stone)' }}>Mathematical estimates only. They are not verified construction requirements and never replace engineering, code review or professional design approval.</p>
      </Card>
    </AdminShell>
  );
}
