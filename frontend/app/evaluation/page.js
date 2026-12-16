
'use client';

import { useEffect, useState } from 'react';
import { api, when } from '@/lib/api';
import { Card, Btn, Stat, Err } from '@/components/ui';

export default function Evaluation() {
  const [run, setRun] = useState(null);
  const [hist, setHist] = useState([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = async () => {
    setErr('');

    try {
      const data = await api('/api/eval/latest');

      const history = Array.isArray(data?.history)
        ? [...data.history].reverse()
        : [];

      setHist(history);
      setRun(data?.latest || null);
    } catch (e) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const go = async () => {
    setBusy(true);
    setErr('');

    try {
      const result = await api('/api/eval/run', {
        method: 'POST',
      });

      setRun(result?.run || result);
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const addNote = async () => {
    if (!note.trim()) {
      setErr('Enter a playbook rule');
      return;
    }

    setBusy(true);
    setErr('');

    try {
      await api('/api/playbook', {
        method: 'POST',
        body: { note: note.trim() },
      });

      setNote('');
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const scenarios = Array.isArray(run?.scenarios)
    ? run.scenarios
    : [];

  const score = Number(run?.score || 0);
  const passedChecks = run?.passedChecks ?? 0;
  const totalChecks = run?.totalChecks ?? 0;
  const cost = Number(run?.costUsd || 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">
            AI evaluation
          </h1>
          <p className="text-sm text-stone-500">
            Replays mandatory scenarios and price-accuracy tests through the live agent.
          </p>
        </div>

        <Btn disabled={busy} onClick={go}>
          {busy ? 'Running scenarios…' : 'Run evaluation'}
        </Btn>
      </div>

      <Err e={err} />

      {run && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat
              label="Score"
              value={`${score}%`}
              hint={`${passedChecks}/${totalChecks} checks`}
            />

            <Stat
              label="Scenarios passed"
              value={`${run.scenariosPassed ?? 0}/${scenarios.length}`}
            />

            <Stat
              label="Avg latency"
              value={`${run.avgLatencyMs ?? 0} ms`}
            />

            <Stat
              label="LLM failures handled"
              value={run.fallbackCount ?? 0}
            />

            <Stat
              label="Eval cost"
              value={`$${cost.toFixed(4)}`}
              hint={`${run.turns ?? 0} turns`}
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {scenarios.map((scenario, index) => (
              <Card
                key={scenario.id || index}
                title={scenario.name || scenario.id || `Scenario ${index + 1}`}
                action={
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      scenario.passed
                        ? 'bg-green-100 text-green-800'
                        : 'bg-red-100 text-red-800'
                    }`}
                  >
                    {scenario.passed ? 'pass' : 'fail'}
                  </span>
                }
              >
                <ul className="space-y-1 text-sm">
                  {(scenario.checks || []).map((check, i) => (
                    <li key={i} className="flex gap-2">
                      <span className={check.pass ? 'text-green-600' : 'text-red-600'}>
                        {check.pass ? '✓' : '✗'}
                      </span>
                      <span>{check.name}</span>
                    </li>
                  ))}
                </ul>

                {scenario.error && (
                  <p className="mt-2 text-xs text-red-700">
                    {scenario.error}
                  </p>
                )}
              </Card>
            ))}
          </div>

          {hist.length > 0 && (
            <Card title="Score history">
              <div className="flex flex-wrap gap-3 text-sm">
                {hist.map((item, index) => (
                  <span
                    key={`${item.ranAt}-${index}`}
                    className="rounded bg-stone-100 px-2 py-1"
                  >
                    {when(item.ranAt)}: {item.score}%
                  </span>
                ))}
              </div>
            </Card>
          )}
        </>
      )}

      {!run && (
        <Card>
          <p className="text-sm text-stone-600">
            No evaluation run yet. Select Run evaluation to test the agent.
          </p>
        </Card>
      )}

      <Card title="Improvement loop: agent playbook">
        <p className="mb-3 text-sm text-stone-600">
          Add human-reviewed corrections to the global agent playbook.
          These rules can guide future agent replies.
        </p>

        <div className="flex gap-2">
          <input
            className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            placeholder="Enter a correction or agent behaviour rule"
            value={note}
            disabled={busy}
            onChange={(e) => setNote(e.target.value)}
          />

          <Btn
            onClick={addNote}
            disabled={busy || !note.trim()}
          >
            Add rule
          </Btn>
        </div>
      </Card>
    </div>
  );
}
