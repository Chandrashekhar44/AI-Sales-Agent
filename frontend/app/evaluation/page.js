'use client';
import { useEffect, useState } from 'react';
import { api, when } from '@/lib/api';
import { Card, Btn, Stat, Err } from '@/components/ui';

export default function Evaluation() {
  const [run, setRun] = useState(null); const [hist, setHist] = useState([]); const [pb, setPb] = useState([]); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const load = () => { api('/api/eval/latest').then((x) => { setRun(x.latest); setHist(x.history); }); api('/api/playbook').then(setPb); };
  useEffect(() => { load(); }, []);
  const go = async () => { setBusy(true); setErr(''); try { setRun(await api('/api/eval/run', { method: 'POST' })); load(); } catch (e) { setErr(e.message); } setBusy(false); };
  const addNote = async () => { if (!note.trim()) return; await api('/api/playbook', { method: 'POST', body: { note } }); setNote(''); load(); };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-2xl font-semibold text-stone-900">AI evaluation</h1><p className="text-sm text-stone-500">Replays the mandatory scenarios and a price-accuracy test through the live agent and checks each behaviour.</p></div><Btn disabled={busy} onClick={go}>{busy ? 'Running scenarios…' : 'Run evaluation'}</Btn></div>
      <Err e={err} />
      {run && <>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5"><Stat label="Score" value={run.score + '%'} hint={`${run.passedChecks}/${run.totalChecks} checks`} /><Stat label="Scenarios passed" value={`${run.scenariosPassed}/${run.scenarios.length}`} /><Stat label="Avg latency" value={run.avgLatencyMs + ' ms'} /><Stat label="LLM failures handled" value={run.fallbackCount} /><Stat label="Eval cost" value={'$' + run.costUsd.toFixed(4)} hint={`${run.turns} turns`} /></div>
        <div className="grid gap-4 md:grid-cols-2">{run.scenarios.map((s) => <Card key={s.id} title={s.name} action={<span className={`rounded-full px-2 py-0.5 text-xs font-medium ${s.passed ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>{s.passed ? 'pass' : 'fail'}</span>}>
          <ul className="space-y-1 text-sm">{s.checks.map((c, i) => <li key={i} className="flex gap-2"><span className={c.pass ? 'text-green-600' : 'text-red-600'}>{c.pass ? '✓' : '✗'}</span><span>{c.name}</span></li>)}</ul>{s.error && <p className="mt-2 text-xs text-red-700">{s.error}</p>}</Card>)}</div>
        {hist.length > 1 && <Card title="Score history"><div className="flex flex-wrap gap-3 text-sm">{hist.map((h, i) => <span key={i} className="rounded bg-stone-100 px-2 py-1">{when(h.ranAt)}: {h.score}%</span>)}</div></Card>}
      </>}
      {!run && <Card><p className="text-sm text-stone-600">No evaluation run yet. Select <b>Run evaluation</b>.</p></Card>}
      <Card title="Improvement loop: agent playbook">
        <p className="mb-3 text-sm text-stone-600">Thumbs-down a reply in Sales chat and write the correct behaviour, or add a rule here. The latest rules are injected into the agent prompt, so reviewers can fix behaviour without a deploy. Failing eval checks become the next rules to add.</p>
        <div className="mb-3 flex gap-2"><input className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" placeholder="e.g. When a lead mentions budget under ₹20k, lead with the Digital Marketing course" value={note} onChange={(e) => setNote(e.target.value)} /><Btn onClick={addNote}>Add rule</Btn></div>
        <ul className="list-inside list-disc space-y-1 text-sm text-stone-700">{pb.map((p) => <li key={p.id}>{p.note}</li>)}{!pb.length && <li className="list-none text-stone-500">No rules yet.</li>}</ul>
      </Card>
    </div>
  );
}
