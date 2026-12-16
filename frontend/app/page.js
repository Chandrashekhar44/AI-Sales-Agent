'use client';
import { useEffect, useState } from 'react';
import { api, inr } from '@/lib/api';
import { Card, Stat, Btn, Bar, Sev, Err, useConfig } from '@/components/ui';

export default function Dashboard() {
  const [r, setR] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState('');
  const { cfg } = useConfig();
  const load = () => api('/api/report/live').then(setR).catch((e) => setErr(e.message));
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, []);
  const run = async (key, fn) => { setBusy(key); setErr(''); try { await fn(); await load(); } catch (e) { setErr(e.message); } setBusy(''); };
  if (!r) return <div><Err e={err} /><p className="text-stone-500">Loading… (is the backend running at NEXT_PUBLIC_API_URL?)</p></div>;
  const t = r.totals, a = r.aiPerf, u = r.unitEconomics;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-semibold text-stone-900">Sales performance</h1><p className="text-sm text-stone-500">Live from agent conversations · engine: {cfg?.mode || a.mode}</p></div>
        <div className="flex gap-2">
          <Btn kind="secondary" disabled={!!busy} onClick={() => run('sim', () => api('/api/demo/simulate', { method: 'POST' }))}>{busy === 'sim' ? 'Running 7 sample customers…' : 'Load demo customers'}</Btn>
          <Btn disabled={!!busy} onClick={() => run('rep', () => api('/api/report/generate', { method: 'POST' }))}>{busy === 'rep' ? 'Generating…' : 'Generate report now'}</Btn>
        </div>
      </div>
      <Err e={err} />
      {!t.leads && <Card><p className="text-stone-600">No leads yet. Select <b>Load demo customers</b> to run seven synthetic customers through the agent, or add a lead in <b>Sales chat</b>.</p></Card>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
        <Stat label="Leads" value={t.leads} hint={`${r.last24h.newLeads} in last 24h`} />
        <Stat label="Converted" value={t.converted} hint={`${t.conversionRate}% conversion`} />
        <Stat label="Revenue" value={inr(t.revenue)} />
        <Stat label="Warm leads" value={t.undecided + t.interested + t.paymentPending} hint="interested / undecided / paying" />
        <Stat label="Lost / opted out" value={t.lost + t.optedOut} />
        <Stat label="Escalated" value={t.escalated} hint={`${r.pendingCallbacks} callbacks pending`} />
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Sales funnel" className="lg:col-span-2">
          <div className="space-y-3">{r.funnel.map((f) => (
            <div key={f.stage}><div className="mb-1 flex justify-between text-sm"><span>{f.stage}</span><span className="text-stone-500">{f.count} · {f.pctOfPrev}% of previous</span></div><Bar pct={f.pctOfTotal} /></div>))}</div>
        </Card>
        <Card title="Objections raised">
          {r.objections.length ? r.objections.map((o) => <div key={o.type} className="mb-2"><div className="mb-1 flex justify-between text-sm"><span>{o.type.replace(/_/g, ' ')}</span><span className="text-stone-500">{o.leads}</span></div><Bar pct={(o.leads / Math.max(1, r.funnel[1].count)) * 100} color="bg-amber-500" /></div>) : <p className="text-sm text-stone-500">None yet.</p>}
          <h3 className="mb-2 mt-5 text-sm font-semibold">Lost sales</h3>
          {r.lostReasons.length ? r.lostReasons.map((o) => <div key={o.reason} className="flex justify-between text-sm"><span>{o.reason}</span><span className="text-stone-500">{o.leads}</span></div>) : <p className="text-sm text-stone-500">None yet.</p>}
        </Card>
      </div>
      <Card title="Insights and recommended actions">
        <ul className="space-y-3">{r.insights.map((i, k) => <li key={k} className="flex gap-3"><Sev s={i.severity} /><div className="text-sm"><div className="font-medium text-stone-900">{i.title}</div><div className="text-stone-600">{i.detail}</div><div className="text-brand-700">Do this: {i.action}</div></div></li>)}</ul>
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Product demand">
          <table className="w-full text-sm"><thead className="text-left text-stone-500"><tr><th className="pb-2 font-medium">Course</th><th className="font-medium">Leads</th><th className="font-medium">Pay links</th><th className="font-medium">Won</th><th className="text-right font-medium">Revenue</th></tr></thead>
            <tbody>{r.productDemand.map((p) => <tr key={p.id} className="border-t border-stone-100"><td className="py-2">{p.product}</td><td>{p.leads}</td><td>{p.paymentLinks}</td><td>{p.converted}</td><td className="text-right">{inr(p.revenue)}</td></tr>)}</tbody></table>
        </Card>
        <Card title="AI performance, latency and cost">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
            {[['AI interactions', a.interactions], ['Avg / p95 latency', `${a.avgLatencyMs} / ${a.p95LatencyMs} ms`], ['LLM fallback rate', a.fallbackRate + '%'], ['Hallucination flags', a.hallucinationFlagRate + '%'], ['Task completion', a.taskCompletionRate + '%'], ['Escalation rate', a.escalationRate + '%'], ['Cost / interaction', '$' + a.costPerInteractionUsd.toFixed(5)], ['Total AI cost', '$' + a.totalCostUsd.toFixed(4)], ['Cost / lead', inr(u.costPerLeadInr) + ` (human ${inr(u.humanCostPerLeadInr)})`], ['Cost / conversion', u.costPerConversionInr == null ? 'n/a' : inr(u.costPerConversionInr)]].map(([k, v]) => <div key={k} className="flex justify-between border-b border-stone-100 pb-1"><dt className="text-stone-500">{k}</dt><dd className="font-medium">{v}</dd></div>)}
          </dl>
        </Card>
      </div>
    </div>
  );
}
