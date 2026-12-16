
'use client';

import { useEffect, useState } from 'react';
import { api, when } from '@/lib/api';
import { Card, Btn, Err, Sev } from '@/components/ui';

export default function Reports() {
  const [r, setR] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = async () => {
    try {
      setErr('');
      const data = await api('/api/report/live');
      setR(data);
    } catch (e) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const gen = async () => {
    setBusy(true);
    setErr('');

    try {
      const data = await api('/api/report/generate', {
        method: 'POST',
      });

      setR(data);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const download = () => {
    if (!r?.markdown) {
      setErr('No markdown report is available.');
      return;
    }

    const blob = new Blob([r.markdown], {
      type: 'text/markdown;charset=utf-8',
    });

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');

    a.href = url;
    a.download = `edunova-report-${r.date || 'latest'}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();

    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">
            Automated management reports
          </h1>
          <p className="text-sm text-stone-500">
            View live sales insights and generate a management report on demand.
          </p>
        </div>

        <Btn disabled={busy} onClick={gen}>
          {busy ? 'Generating…' : 'Generate report now'}
        </Btn>
      </div>

      <Err e={err} />

      {r && (
        <Card
          title={`Report for ${r.date || 'today'}`}
          action={
            <button
              onClick={download}
              disabled={!r.markdown}
              className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm hover:bg-stone-100 disabled:opacity-50"
            >
              Download .md
            </button>
          }
        >
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="rounded-lg bg-stone-50 p-3">
              <p className="text-xs text-stone-500">Total leads</p>
              <p className="text-xl font-semibold">
                {r.totals?.leads ?? 0}
              </p>
            </div>

            <div className="rounded-lg bg-stone-50 p-3">
              <p className="text-xs text-stone-500">Converted</p>
              <p className="text-xl font-semibold">
                {r.totals?.converted ?? 0}
              </p>
            </div>

            <div className="rounded-lg bg-stone-50 p-3">
              <p className="text-xs text-stone-500">Conversion rate</p>
              <p className="text-xl font-semibold">
                {r.totals?.conversionRate ?? 0}%
              </p>
            </div>

            <div className="rounded-lg bg-stone-50 p-3">
              <p className="text-xs text-stone-500">Revenue</p>
              <p className="text-xl font-semibold">
                ₹{Math.round(r.totals?.revenue ?? 0).toLocaleString('en-IN')}
              </p>
            </div>
          </div>

          {r.narrative && (
            <>
              <h3 className="mb-2 font-medium">Executive summary</h3>
              <p className="mb-4 rounded-lg bg-brand-50 p-3 text-sm text-stone-800">
                {r.narrative}
              </p>
            </>
          )}

          <h3 className="mb-2 font-medium">Insights</h3>

          <ul className="mb-5 space-y-2 text-sm">
            {(r.insights || []).map((item, index) => (
              <li key={index} className="flex gap-2">
                <Sev s={item.severity} />
                <span>
                  <b>{item.title}.</b> {item.detail}{' '}
                  <span className="text-brand-700">
                    {item.action}
                  </span>
                </span>
              </li>
            ))}

            {!r.insights?.length && (
              <li className="text-stone-500">
                No insights available yet.
              </li>
            )}
          </ul>

          {r.markdown && (
            <>
              <h3 className="mb-2 font-medium">
                Full report (markdown)
              </h3>

              <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-lg bg-stone-50 p-3 text-xs text-stone-700">
                {r.markdown}
              </pre>
            </>
          )}

          <p className="mt-3 text-xs text-stone-400">
            Last generated: {when(r.generatedAt)}
          </p>
        </Card>
      )}

      {!r && !err && (
        <Card>
          <p className="text-sm text-stone-500">
            Loading report data…
          </p>
        </Card>
      )}
    </div>
  );
}
