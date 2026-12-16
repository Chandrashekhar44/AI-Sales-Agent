
'use client';

import { useEffect, useState } from 'react';
import { api, inr } from '@/lib/api';
import { Card, Stat, Btn, Bar, Sev, Err, useConfig } from '@/components/ui';

export default function Dashboard() {
  const [r, setR] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const { cfg } = useConfig();

  const load = async () => {
    try {
      const data = await api('/api/report/live');
      setR(data);
      setErr('');
    } catch (e) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);

  const run = async (key, fn) => {
    setBusy(key);
    setErr('');

    try {
      await fn();
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy('');
    }
  };

  if (!r) {
    return (
      <div>
        <Err e={err} />
        <p className="text-stone-500">
          Loading… (check whether the backend is running at NEXT_PUBLIC_API_URL)
        </p>
      </div>
    );
  }

  const t = r.totals || {};
  const a = r.aiPerf || {};
  const u = r.unitEconomics || {};
  const last24h = r.last24h || {};
  const funnel = Array.isArray(r.funnel) ? r.funnel : [];
  const objections = Array.isArray(r.objections) ? r.objections : [];
  const lostReasons = Array.isArray(r.lostReasons) ? r.lostReasons : [];
  const productDemand = Array.isArray(r.productDemand) ? r.productDemand : [];
  const insights = Array.isArray(r.insights) ? r.insights : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">
            Sales performance
          </h1>
          <p className="text-sm text-stone-500">
            Live from agent conversations · engine: {cfg?.mode || a.mode || 'Unknown'}
          </p>
        </div>

        <div className="flex gap-2">
          <Btn
            kind="secondary"
            disabled={!!busy}
            onClick={() =>
              run('sim', () =>
                api('/api/demo/simulate', { method: 'POST' })
              )
            }
          >
            {busy === 'sim' ? 'Running sample customers…' : 'Load demo customers'}
          </Btn>

          <Btn
            disabled={!!busy}
            onClick={() =>
              run('rep', () =>
                api('/api/report/generate', { method: 'POST' })
              )
            }
          >
            {busy === 'rep' ? 'Generating…' : 'Generate report now'}
          </Btn>
        </div>
      </div>

      <Err e={err} />

      {!t.leads && (
        <Card>
          <p className="text-stone-600">
            No leads yet. Select <b>Load demo customers</b> to run
            synthetic customers through the agent, or add a lead in
            <b> Sales chat</b>.
          </p>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
        <Stat
          label="Leads"
          value={t.leads || 0}
          hint={`${last24h.newLeads || 0} in last 24h`}
        />
        <Stat
          label="Converted"
          value={t.converted || 0}
          hint={`${t.conversionRate || 0}% conversion`}
        />
        <Stat label="Revenue" value={inr(t.revenue)} />
        <Stat
          label="Warm leads"
          value={(t.undecided || 0) + (t.interested || 0) + (t.paymentPending || 0)}
          hint="interested / undecided / paying"
        />
        <Stat
          label="Lost / opted out"
          value={(t.lost || 0) + (t.optedOut || 0)}
        />
        <Stat
          label="Escalated"
          value={t.escalated || 0}
          hint={`${r.pendingCallbacks || 0} callbacks pending`}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Sales funnel" className="lg:col-span-2">
          <div className="space-y-3">
            {funnel.map((f) => (
              <div key={f.stage}>
                <div className="mb-1 flex justify-between text-sm">
                  <span>{f.stage}</span>
                  <span className="text-stone-500">
                    {f.count} · {f.pctOfPrev}% of previous
                  </span>
                </div>
                <Bar pct={f.pctOfTotal} />
              </div>
            ))}
          </div>
        </Card>

        <Card title="Objections raised">
          {objections.length ? (
            objections.map((o) => (
              <div key={o.type} className="mb-2">
                <div className="mb-1 flex justify-between text-sm">
                  <span>{o.type.replace(/_/g, ' ')}</span>
                  <span className="text-stone-500">{o.leads}</span>
                </div>
                <Bar
                  pct={(o.leads / Math.max(1, funnel[1]?.count || 0)) * 100}
                  color="bg-amber-500"
                />
              </div>
            ))
          ) : (
            <p className="text-sm text-stone-500">None yet.</p>
          )}

          <h3 className="mb-2 mt-5 text-sm font-semibold">Lost sales</h3>

          {lostReasons.length ? (
            lostReasons.map((o) => (
              <div key={o.reason} className="flex justify-between text-sm">
                <span>{o.reason}</span>
                <span className="text-stone-500">{o.leads}</span>
              </div>
            ))
          ) : (
            <p className="text-sm text-stone-500">None yet.</p>
          )}
        </Card>
      </div>

      <Card title="Insights and recommended actions">
        <ul className="space-y-3">
          {insights.map((i, k) => (
            <li key={k} className="flex gap-3">
              <Sev s={i.severity} />
              <div className="text-sm">
                <div className="font-medium text-stone-900">{i.title}</div>
                <div className="text-stone-600">{i.detail}</div>
                <div className="text-brand-700">Do this: {i.action}</div>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Product demand">
          <table className="w-full text-sm">
            <thead className="text-left text-stone-500">
              <tr>
                <th className="pb-2 font-medium">Course</th>
                <th className="font-medium">Leads</th>
                <th className="font-medium">Pay links</th>
                <th className="font-medium">Won</th>
                <th className="text-right font-medium">Revenue</th>
              </tr>
            </thead>
            <tbody>
              {productDemand.map((p) => (
                <tr key={p.id} className="border-t border-stone-100">
                  <td className="py-2">{p.product}</td>
                  <td>{p.leads}</td>
                  <td>{p.paymentLinks}</td>
                  <td>{p.converted}</td>
                  <td className="text-right">{inr(p.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title="AI performance, latency and cost">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
            {[
              ['AI interactions', a.interactions || 0],
              ['Avg / p95 latency', `${a.avgLatencyMs || 0} / ${a.p95LatencyMs || 0} ms`],
              ['LLM fallback rate', `${a.fallbackRate || 0}%`],
              ['Hallucination flags', `${a.hallucinationFlagRate || 0}%`],
              ['Task completion', `${a.taskCompletionRate || 0}%`],
              ['Escalation rate', `${a.escalationRate || 0}%`],
              ['Cost / interaction', '$' + Number(a.costPerInteractionUsd || 0).toFixed(5)],
              ['Total AI cost', '$' + Number(a.totalCostUsd || 0).toFixed(4)],
              ['Cost / lead', `${inr(u.costPerLeadInr)} (human ${inr(u.humanCostPerLeadInr)})`],
              ['Cost / conversion', u.costPerConversionInr == null ? 'n/a' : inr(u.costPerConversionInr)]
            ].map(([k, v]) => (
              <div
                key={k}
                className="flex justify-between border-b border-stone-100 pb-1"
              >
                <dt className="text-stone-500">{k}</dt>
                <dd className="font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </div>
  );
}
