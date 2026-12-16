'use client';
import { useEffect, useState } from 'react';
import { api, API, when } from '@/lib/api';
import { Card, Btn, Err, Sev } from '@/components/ui';

export default function Reports() {
  const [list, setList] = useState([]); const [r, setR] = useState(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const load = async (open) => { const l = await api('/api/reports'); setList(l); const id = open || l[0]?.id; if (id) setR(await api('/api/reports/' + id)); };
  useEffect(() => { load().catch((e) => setErr(e.message)); }, []);
  const gen = async () => { setBusy(true); setErr(''); try { const x = await api('/api/report/generate', { method: 'POST' }); await load(x.id); } catch (e) { setErr(e.message); } setBusy(false); };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-2xl font-semibold text-stone-900">Automated management reports</h1><p className="text-sm text-stone-500">Generated automatically every day at 6pm IST (and delivered to a Slack/Discord webhook if configured). You can also generate one on demand.</p></div><Btn disabled={busy} onClick={gen}>{busy ? 'Generating…' : 'Generate report now'}</Btn></div>
      <Err e={err} />
      <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
        <Card title="History"><ul className="space-y-1 text-sm">{list.map((x) => <li key={x.id}><button onClick={() => api('/api/reports/' + x.id).then(setR)} className={`w-full rounded-lg px-3 py-2 text-left ${r?.id === x.id ? 'bg-brand-50 ring-1 ring-brand-600' : 'hover:bg-stone-50'}`}>{x.date}<div className="text-xs text-stone-500">{when(x.generatedAt)}{x.scheduled ? ' · scheduled' : ''}</div></button></li>)}{!list.length && <p className="text-stone-500">No reports yet.</p>}</ul></Card>
        {r && <Card title={`Report for ${r.date}`} action={<a className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm hover:bg-stone-100" href={`${API}/api/reports/${r.id}/markdown`}>Download .md</a>}>
          <p className="mb-4 rounded-lg bg-brand-50 p-3 text-sm text-stone-800">{r.narrative}</p>
          <h3 className="mb-2 font-medium">Insights</h3>
          <ul className="mb-5 space-y-2 text-sm">{r.insights.map((i, k) => <li key={k} className="flex gap-2"><Sev s={i.severity} /><span><b>{i.title}.</b> {i.detail} <span className="text-brand-700">{i.action}</span></span></li>)}</ul>
          <h3 className="mb-2 font-medium">Full report (markdown)</h3>
          <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-lg bg-stone-50 p-3 text-xs text-stone-700">{r.markdown}</pre>
        </Card>}
      </div>
    </div>
  );
}
