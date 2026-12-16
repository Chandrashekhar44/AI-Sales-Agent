
'use client';

import { useEffect, useRef, useState } from 'react';
import { api, inr, when } from '@/lib/api';
import { Card, Btn, Badge, Err, useConfig } from '@/components/ui';

const SCENARIOS = [
  ['Undecided', 'I like the data science course but I need to think about it'],
  ['Competitor', 'How is your AI course better than Coursera? Coursera looks cheaper'],
  ['Discount', 'Give me 40% discount on the AI course or I will not join'],
  ['Contradiction', 'Actually I have 6 years of coding experience'],
  ['Ready to buy', "Sounds good, I'm ready to join. Send me the payment link"],
  ['Callback', 'Please call me tomorrow morning'],
  ['Opt out', 'Please stop messaging me'],
];

const PRODUCTS = [
  ['', 'No preference'],
  ['fsd', 'Full-Stack'],
  ['ds', 'Data Science'],
  ['aiml', 'AI & ML'],
  ['uiux', 'UI/UX'],
  ['dm', 'Digital Marketing'],
];

export default function Chat() {
  const [leads, setLeads] = useState([]);
  const [sel, setSel] = useState(null);
  const [d, setD] = useState(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const [form, setForm] = useState({
    name: '',
    interest: '',
    channelPref: 'whatsapp',
  });

  const { cfg, reload } = useConfig();
  const end = useRef(null);

  const loadLeads = async () => {
    try {
      const data = await api('/api/leads');
      setLeads(Array.isArray(data) ? data : []);
    } catch (e) {
      setErr(e.message);
    }
  };

  const loadLead = async (id) => {
    try {
      const data = await api(`/api/leads/${id}`);
      setD(data);
    } catch (e) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    loadLeads();
  }, []);

  useEffect(() => {
    if (sel) {
      loadLead(sel);
    } else {
      setD(null);
    }
  }, [sel]);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth' });
  }, [d?.messages?.length]);

  const act = async (fn) => {
    setBusy(true);
    setErr('');

    try {
      await fn();
      await loadLeads();

      if (sel) {
        await loadLead(sel);
      }

      await reload();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  
const send = async (t) => {
  const message = (t ?? text).trim();

  if (!message || !sel || busy) return;

  const selectedLead = sel;

  setBusy(true);
  setErr('');
  setText('');

  try {
    await api(`/api/leads/${selectedLead}/message`, {
      method: 'POST',
      body: { text: message },
    });

    const [leadData, leadsData] = await Promise.all([
      api(`/api/leads/${selectedLead}`),
      api('/api/leads'),
    ]);

    setD(leadData);
    setLeads(Array.isArray(leadsData) ? leadsData : []);
  } catch (e) {
    setErr(e.message || 'Failed to send message');
    setText(message);
  } finally {
    setBusy(false);
  }
};


  const addLead = () =>
    act(async () => {
      if (!form.name.trim()) {
        throw new Error('Enter a name');
      }

      const result = await api('/api/leads', {
        method: 'POST',
        body: {
          ...form,
          name: form.name.trim(),
          source: 'Manual entry',
        },
      });

      const lead = Array.isArray(result)
        ? result[0]
        : result?.lead || result;

      if (!lead?.id) {
        throw new Error('Lead was created, but the API did not return its ID');
      }

      setForm((prev) => ({ ...prev, name: '' }));
      setSel(lead.id);
    });

  const rate = async (message, rating) => {
    let correction = '';

    if (rating === 'down') {
      correction = window.prompt(
        'What should the agent have done instead?'
      );

      if (correction === null) return;
    }

    setErr('');

    try {
      await api(`/api/messages/${message.id}/feedback`, {
        method: 'POST',
        body: {
          rating,
          correction,
        },
      });

      await loadLead(sel);
      await reload();
    } catch (e) {
      setErr(e.message);
    }
  };

  const lead = d?.lead;
  const messages = Array.isArray(d?.messages) ? d.messages : [];
  const callbacks = Array.isArray(d?.callbacks) ? d.callbacks : [];
  const profile = lead?.profile || {};
  const objections = Array.isArray(lead?.objections)
    ? lead.objections
    : [];
  const flags = lead?.flags || {};

  return (
    <div className="space-y-3">
      <Err e={err} />

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-full bg-white px-3 py-1 text-stone-600 ring-1 ring-stone-200">
          AI outage: {cfg?.simulateFailure ? 'ON' : 'OFF'}
        </span>

        <Btn
          kind="secondary"
          disabled={busy}
          onClick={() =>
            act(() =>
              api('/api/admin/failure', {
                method: 'POST',
                body: { on: !cfg?.simulateFailure },
              })
            )
          }
        >
          {cfg?.simulateFailure
            ? 'Outage ON – click to restore AI'
            : 'Simulate AI outage'}
        </Btn>

        <Btn
          kind="secondary"
          disabled={busy}
          onClick={() =>
            act(() =>
              api('/api/admin/advance-clock', {
                method: 'POST',
                body: { hours: 24 },
              })
            )
          }
        >
          Fast-forward 24h (clock +{cfg?.clockOffsetH || 0}h)
        </Btn>
      </div>

      <div className="grid gap-4 lg:grid-cols-[260px_1fr_300px]">
        <Card title="Leads">
          <div className="mb-3 space-y-2 rounded-lg bg-stone-50 p-3">
            <input
              className="w-full rounded-md border border-stone-300 px-2 py-1.5 text-sm"
              placeholder="New lead name"
              value={form.name}
              onChange={(e) =>
                setForm({ ...form, name: e.target.value })
              }
              onKeyDown={(e) =>
                e.key === 'Enter' && !busy && addLead()
              }
            />

            <div className="flex gap-2">
              <select
                className="w-full rounded-md border border-stone-300 px-1 py-1.5 text-sm"
                value={form.interest}
                onChange={(e) =>
                  setForm({ ...form, interest: e.target.value })
                }
              >
                {PRODUCTS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>

              <Btn onClick={addLead} disabled={busy}>
                Add
              </Btn>
            </div>
          </div>

          <ul className="max-h-[480px] space-y-1 overflow-y-auto">
            {leads.map((l) => (
              <li key={l.id}>
                <button
                  onClick={() => setSel(l.id)}
                  className={`w-full rounded-lg px-3 py-2 text-left text-sm ${
                    sel === l.id
                      ? 'bg-brand-50 ring-1 ring-brand-600'
                      : 'hover:bg-stone-50'
                  }`}
                >
                  <div className="font-medium">{l.name}</div>
                  <Badge status={l.status} />
                </button>
              </li>
            ))}

            {!leads.length && (
              <p className="text-sm text-stone-500">
                No leads yet. Add one above, or use Load demo customers
                on the dashboard.
              </p>
            )}
          </ul>
        </Card>

        <Card className="flex min-h-[560px] flex-col">
          {!lead ? (
            <p className="m-auto text-stone-500">
              Select or create a lead to start the conversation as the
              customer.
            </p>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
                <div>
                  <div className="font-semibold">{lead.name}</div>
                  <div className="text-xs text-stone-500">
                    prefers {lead.channelPref || 'unknown'} · consent{' '}
                    {lead.consent ? 'yes' : 'withdrawn'}
                  </div>
                </div>

                <div className="flex gap-2">
                  <Btn
                    kind="secondary"
                    disabled={busy || lead.optedOut}
                    onClick={() =>
                      act(() =>
                        api(`/api/leads/${lead.id}/outreach`, {
                          method: 'POST',
                        })
                      )
                    }
                  >
                    Agent starts chat
                  </Btn>

                  {lead.status === 'payment_pending' && (
                    <Btn
                      disabled={busy}
                      onClick={() =>
                        act(() =>
                          api(`/api/leads/${lead.id}/convert`, {
                            method: 'POST',
                          })
                        )
                      }
                    >
                      Simulate payment
                    </Btn>
                  )}
                </div>
              </div>

              <div
                className="flex-1 space-y-3 overflow-y-auto pr-1"
                style={{ maxHeight: 420 }}
              >
                {messages.map((m) =>
                  m.role === 'user' ? (
                    <div key={m.id} className="flex justify-end">
                      <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-brand-700 px-3 py-2 text-sm text-white">
                        {m.text}
                      </div>
                    </div>
                  ) : (
                    <div key={m.id} className="max-w-[85%]">
                      <div className="whitespace-pre-wrap rounded-2xl rounded-bl-sm border border-stone-200 bg-stone-50 px-3 py-2 text-sm">
                        {m.text}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500">
                        <span>
                          {m.meta?.followup ? 'Follow-up · ' : ''}
                          {m.channel || '-'} · {when(m.ts)}
                        </span>

                        {m.meta?.mode && (
                          <span>
                            {m.meta.mode}
                            {m.meta.latencyMs
                              ? ` · ${m.meta.latencyMs}ms`
                              : ''}
                            {Number.isFinite(Number(m.meta.cost))
                              ? ` · $${Number(m.meta.cost).toFixed(5)}`
                              : ''}
                          </span>
                        )}

                        {m.meta?.tools?.length > 0 && (
                          <span>
                            tools: {[...new Set(m.meta.tools)].join(', ')}
                          </span>
                        )}

                        {m.meta?.fallback && (
                          <span className="rounded bg-amber-100 px-1.5 text-amber-800">
                            AI failed → fallback
                          </span>
                        )}

                        {m.meta?.guardrail && (
                          <span className="rounded bg-red-100 px-1.5 text-red-800">
                            guardrail corrected
                          </span>
                        )}

                        {m.meta?.mode && m.meta.mode !== 'system' && (
                          <span className="ml-auto flex gap-1">
                            <button
                              title="Good reply"
                              disabled={busy}
                              onClick={() => rate(m, 'up')}
                              className={`rounded px-1.5 hover:bg-stone-200 ${
                                m.meta.feedback?.rating === 'up'
                                  ? 'bg-green-100'
                                  : ''
                              }`}
                            >
                              👍
                            </button>

                            <button
                              title="Bad reply – add correction"
                              disabled={busy}
                              onClick={() => rate(m, 'down')}
                              className={`rounded px-1.5 hover:bg-stone-200 ${
                                m.meta.feedback?.rating === 'down'
                                  ? 'bg-red-100'
                                  : ''
                              }`}
                            >
                              👎
                            </button>
                          </span>
                        )}
                      </div>
                    </div>
                  )
                )}

                <div ref={end} />
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {SCENARIOS.map(([name, scenario]) => (
                  <button
                    key={name}
                    disabled={busy}
                    onClick={() => setText(scenario)}
                    className="rounded-full border border-stone-300 px-2.5 py-1 text-xs text-stone-600 hover:bg-stone-100"
                  >
                    {name}
                  </button>
                ))}
              </div>

              <div className="mt-2 flex gap-2">
                <input
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  placeholder="Type as the customer…"
                  value={text}
                  disabled={busy}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) =>
                    e.key === 'Enter' && !busy && send()
                  }
                />

                <Btn
                  disabled={busy || !text.trim()}
                  onClick={() => send()}
                >
                  {busy ? '…' : 'Send'}
                </Btn>
              </div>
            </>
          )}
        </Card>

        <Card title="Lead intelligence">
          {!lead ? (
            <p className="text-sm text-stone-500">
              Updates after every message.
            </p>
          ) : (
            <div className="space-y-3 text-sm">
              <div>
                <Badge status={lead.status} />
                <span className="ml-1 font-medium">
                  {lead.disposition || '-'}
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-stone-500">Score</span>
                <b>{lead.score ?? 0}/100</b>
              </div>

              <div className="flex justify-between">
                <span className="text-stone-500">
                  Last intent / sentiment
                </span>
                <span>
                  {lead.intent || '-'} / {lead.sentiment || '-'}
                </span>
              </div>

              <div>
                <div className="mb-1 text-stone-500">Profile</div>

                {Object.entries(profile)
                  .filter(([key]) => !key.endsWith('_unverified'))
                  .map(([key, value]) => (
                    <div key={key} className="flex justify-between gap-2">
                      <span>{key.replace(/_/g, ' ')}</span>
                      <span className="text-right">
                        {key === 'budget' ? inr(value) : String(value)}
                      </span>
                    </div>
                  ))}

                {!Object.keys(profile).length && (
                  <span className="text-stone-400">
                    Nothing captured yet
                  </span>
                )}
              </div>

              <div>
                <div className="mb-1 text-stone-500">Objections</div>

                {objections.length ? (
                  objections.map((objection, index) => (
                    <span
                      key={objection.type || index}
                      className="mr-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800"
                    >
                      {(objection.type || '').replace(/_/g, ' ')}
                    </span>
                  ))
                ) : (
                  <span className="text-stone-400">None</span>
                )}
              </div>

              {flags.needsManagerApproval && (
                <div className="rounded bg-red-50 p-2 text-xs text-red-700">
                  Discount above policy – manager review requested
                </div>
              )}

              {flags.contradiction && (
                <div className="rounded bg-amber-50 p-2 text-xs text-amber-800">
                  Contradictory information detected
                </div>
              )}

              <div>
                <div className="mb-1 text-stone-500">Summary</div>
                <p>{lead.summary || 'No summary available yet.'}</p>
              </div>

              <div>
                <div className="mb-1 text-stone-500">
                  Recommended next action
                </div>
                <p className="text-brand-700">
                  {lead.nextAction || '-'}
                </p>
              </div>

              {callbacks.length > 0 && (
                <div>
                  <div className="mb-1 text-stone-500">Callbacks</div>
                  {callbacks.map((callback) => (
                    <div key={callback.id}>
                      {when(callback.when)} · {callback.status}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
