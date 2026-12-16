
'use client';

import { useEffect, useState } from 'react';
import { api, when } from '@/lib/api';
import { Card, Btn, Badge, Err, useConfig } from '@/components/ui';

export default function Leads() {
  const [leads, setLeads] = useState([]);
  const [dec, setDec] = useState(null);
  const [quiet, setQuiet] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const { cfg, reload } = useConfig();

  const load = async () => {
    try {
      const data = await api('/api/leads');
      setLeads(Array.isArray(data) ? data : []);
      setErr('');
    } catch (e) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const act = async (fn) => {
    setBusy(true);
    setErr('');

    try {
      await fn();
      await load();
      await reload();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const color = {
    sent: 'text-green-700',
    stopped: 'text-stone-600',
    human: 'text-red-700',
    skipped: 'text-stone-500'
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-stone-900">
          Leads and autonomous follow-ups
        </h1>
        <p className="text-sm text-stone-500">
          The engine runs automatically every minute on the server. Run it
          manually here to see each decision and why it was made.
        </p>
      </div>

      <Err e={err} />

      <Card
        title="Follow-up engine"
        action={
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={quiet}
                onChange={(e) => setQuiet(e.target.checked)}
              />
              Respect quiet hours (9am–8pm IST)
            </label>

            <Btn
              kind="secondary"
              disabled={busy}
              onClick={() =>
                act(() =>
                  api('/api/admin/advance-clock', {
                    method: 'POST',
                    body: { hours: 24 }
                  })
                )
              }
            >
              Fast-forward 24h (+{cfg?.clockOffsetH || 0}h)
            </Btn>

            <Btn
              disabled={busy}
              onClick={() =>
                act(async () => {
                  const result = await api('/api/followups/run', {
                    method: 'POST',
                    body: { respectQuietHours: quiet }
                  });

                  setDec(result.decisions || []);
                })
              }
            >
              {busy ? 'Running…' : 'Run follow-up engine'}
            </Btn>
          </div>
        }
      >
        {dec === null ? (
          <p className="text-sm text-stone-500">
            Fast-forward the demo clock, then run the engine. Rules: wait
            24h → 48h → 96h; max 3 attempts; preferred consented channel;
            skip quiet hours and opted-out leads; escalate high-intent leads
            that go quiet; close leads that never reply.
          </p>
        ) : dec.length === 0 ? (
          <p className="text-sm text-stone-500">
            Nothing to do right now.
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {dec.map((x, i) => (
              <li
                key={i}
                className="rounded-lg border border-stone-100 p-2"
              >
                <b>{x.name}</b>{' '}
                <span className={`font-medium ${color[x.action] || 'text-stone-600'}`}>
                  {x.action}
                </span>
                {' — '}
                {x.reason}

                {x.message && (
                  <div className="mt-1 rounded bg-stone-50 p-2 text-stone-700">
                    {x.message}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={`All leads (${leads.length})`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[800px] text-sm">
            <thead className="text-left text-stone-500">
              <tr>
                <th className="pb-2 font-medium">Lead</th>
                <th className="font-medium">Status</th>
                <th className="font-medium">Disposition</th>
                <th className="font-medium">Score</th>
                <th className="font-medium">Follow-ups</th>
                <th className="font-medium">Last contact</th>
                <th className="font-medium">Next action</th>
              </tr>
            </thead>

            <tbody>
              {leads.map((l) => (
                <tr
                  key={l.id}
                  className="border-t border-stone-100 align-top"
                >
                  <td className="py-2 pr-2">
                    <div className="font-medium">{l.name}</div>
                    <div className="text-xs text-stone-500">
                      {l.source || '-'}
                    </div>
                  </td>

                  <td>
                    <Badge status={l.status} />
                  </td>

                  <td className="pr-2">{l.disposition || '-'}</td>
                  <td>{l.score ?? 0}</td>
                  <td>{l.followupCount ?? 0}/3</td>
                  <td>{when(l.lastContactAt)}</td>
                  <td className="text-stone-600">
                    {l.nextAction || '-'}
                  </td>
                </tr>
              ))}

              {!leads.length && (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-stone-500">
                    No leads found. Add a lead through Sales chat or load demo customers.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
