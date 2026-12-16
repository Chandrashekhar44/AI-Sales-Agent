
const { db } = require('./db');

const KEY = process.env.ANTHROPIC_API_KEY;
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5';
const PIN = Number(process.env.PRICE_IN_PER_MTOK || 1);
const POUT = Number(process.env.PRICE_OUT_PER_MTOK || 5);

const enabled = () => !!KEY;

const cost = (u) => ((u.in || 0) * PIN + (u.out || 0) * POUT) / 1e6;

async function once({ system, messages, tools, max_tokens }) {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 25000);

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens,
        system,
        messages,
        ...(tools ? { tools } : {})
      })
    });

    if (!r.ok) {
      throw new Error(`LLM HTTP ${r.status}: ${(await r.text()).slice(0, 160)}`);
    }

    return await r.json();
  } finally {
    clearTimeout(to);
  }
}

async function call({ system, messages, tools, max_tokens = 450 }) {
  if (db.settings.failureMode) {
    throw new Error('Simulated LLM outage');
  }

  if (!KEY) {
    throw new Error('No API key');
  }

  try {
    return await once({ system, messages, tools, max_tokens });
  } catch (e) {
    if (e.message === 'Simulated LLM outage') throw e;

    await new Promise((resolve) => setTimeout(resolve, 400));

    return await once({ system, messages, tools, max_tokens });
  }
}

async function text(system, user, max_tokens = 350) {
  const r = await call({
    system,
    messages: [{ role: 'user', content: user }],
    max_tokens
  });

  return {
    text: r.content
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim(),
    usage: {
      in: r.usage?.input_tokens || 0,
      out: r.usage?.output_tokens || 0
    }
  };
}

module.exports = { enabled, call, text, cost, MODEL };
