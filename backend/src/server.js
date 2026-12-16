
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const { db, pool, save, reset, id, init } = require('./db');
const llm = require('./llm');
const { products } = require('./catalog');
const { handleInbound } = require('./agent');
const { createLead, outreach, convert, view, PERSONAS } = require('./leads');
const { runFollowups } = require('./followups');
const reports = require('./reports');
const { runEval } = require('./eval');
const { now, istHour, istDate } = require('./util');
const { refreshLead } = require('./analysis');

const app = express();

const origins = (process.env.CORS_ORIGIN || '*')
  .split(',')
  .map((s) => s.trim());

app.use(cors({
  origin: origins.includes('*') ? true : origins
}));

app.use(express.json({ limit: '200kb' }));

app.use((req, res, next) => {
  const start = Date.now();

  console.log(`--> ${req.method} ${req.originalUrl}`);

  res.on('finish', () => {
    console.log(
      `<-- ${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - start}ms`
    );
  });

  res.on('close', () => {
    if (!res.writableEnded) {
      console.log(`!! Connection closed: ${req.method} ${req.originalUrl}`);
    }
  });

  next();
});

let initialization;

app.use(async (req, res, next) => {
  try {
    if (!initialization) {
      initialization = init().catch((error) => {
        initialization = null;
        throw error;
      });
    }

    await initialization;
    next();
  } catch (error) {
    next(error);
  }
});

const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((e) => {
    console.error(e);
    res.status(e.status || 400).json({ error: e.message });
  });

const real = () => db.leads.filter((l) => !l.isEval);

app.get('/', (_, res) =>
  res.json({ service: 'EduNova AI Sales Agent API', ok: true })
);

app.get('/api/health', wrap(async (_, res) => {
  await pool.query('SELECT 1');

  res.json({
    ok: true,
    database: 'connected',
    time: new Date().toISOString()
  });
}));

app.get('/api/config', (_, res) =>
  res.json({
    llm: llm.enabled(),
    model: llm.enabled() ? llm.MODEL : 'rule-based',
    mode: llm.enabled()
      ? 'Claude + rule-based fallback'
      : 'Rule-based engine (add ANTHROPIC_API_KEY for the LLM agent)',
    simulateFailure: db.settings.failureMode,
    clock: now(),
    clockOffsetH: Math.round((db.settings.clockOffset || 0) / 3600e3),
    istHour: istHour()
  })
);

app.get('/api/products', (_, res) => res.json(products));

app.get('/api/leads', wrap(async (_, res) => {
  const leads = real()
    .map((l) => view(refreshLead(l)))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  res.json(leads);
}));

app.post('/api/leads', wrap(async (req, res) => {
  const arr = Array.isArray(req.body) ? req.body : [req.body];
  const created = await Promise.all(arr.map((d) => createLead(d)));

  res.json(created.map((l) => view(l)));
}));

app.get('/api/leads/:id', wrap((req, res) => {
  const l = db.leads.find((x) => x.id === req.params.id);

  if (!l) {
    throw Object.assign(new Error('Lead not found'), { status: 404 });
  }

  res.json({
    lead: view(refreshLead(l)),
    messages: db.messages
      .filter((m) => m.leadId === l.id)
      .sort((a, b) => new Date(a.ts) - new Date(b.ts)),
    callbacks: db.callbacks.filter((c) => c.leadId === l.id),
    events: db.events.filter((e) => e.leadId === l.id).slice(-15)
  });
}));

app.post('/api/leads/:id/message', wrap(async (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 1000);

  if (!text) {
    throw new Error('text required');
  }

  const r = await handleInbound(
    req.params.id,
    text,
    req.body.channel || 'whatsapp'
  );

  res.json({ ...r, lead: view(r.lead) });
}));

app.post('/api/leads/:id/outreach', wrap(async (req, res) => {
  const r = await outreach(req.params.id);
  res.json({ ...r, lead: view(r.lead) });
}));

app.post('/api/leads/:id/convert', wrap(async (req, res) => {
  const lead = await convert(req.params.id);
  res.json(view(lead));
}));

app.post('/api/messages/:id/feedback', wrap(async (req, res) => {
  const m = db.messages.find((x) => x.id === req.params.id);

  if (!m) {
    throw Object.assign(new Error('Message not found'), { status: 404 });
  }

  const { rating, correction } = req.body;

  m.meta = {
    ...m.meta,
    feedback: {
      rating,
      correction: correction || '',
      at: now()
    }
  };

  if (rating === 'down' && correction && correction.trim()) {
    db.playbook.push({
      id: id(),
      note: correction.trim().slice(0, 300),
      from: m.id,
      at: now()
    });
  }

  await save();

  res.json({ ok: true, playbook: db.playbook.length });
}));

app.get('/api/playbook', (_, res) => res.json(db.playbook));

app.post('/api/playbook', wrap(async (req, res) => {
  if (!req.body.note) {
    throw new Error('note required');
  }

  db.playbook.push({
    id: id(),
    note: String(req.body.note).slice(0, 300),
    at: now()
  });

  await save();

  res.json(db.playbook);
}));

app.post('/api/demo/simulate', wrap(async (_, res) => {
  const out = [];

  for (const p of PERSONAS) {
    if (db.leads.some((l) => l.phone === p.phone)) {
      continue;
    }

    const l = await createLead(p);

    await outreach(l.id);

    for (const s of p.say) {
      await handleInbound(l.id, s);
    }

    if (p.pay) {
      await convert(l.id);
    }

    out.push(l.name);
  }

  await save();

  res.json({ created: out });
}));

app.post('/api/admin/failure', wrap(async (req, res) => {
  db.settings.failureMode = !!req.body.on;

  await save();

  res.json({ simulateFailure: db.settings.failureMode });
}));

app.post('/api/admin/advance-clock', wrap(async (req, res) => {
  db.settings.clockOffset =
    (db.settings.clockOffset || 0) +
    Number(req.body.hours || 24) * 3600e3;

  await save();

  res.json({
    clock: now(),
    offsetH: db.settings.clockOffset / 3600e3
  });
}));

app.post('/api/admin/reset', wrap(async (_, res) => {
  await reset();
  res.json({ ok: true });
}));

app.post('/api/followups/run', wrap(async (req, res) => {
  const decisions = await runFollowups({
    respectQuietHours: req.body.respectQuietHours !== false
  });

  res.json({ decisions });
}));

app.get('/api/report/live', wrap((_, res) =>
  res.json(reports.compute())
));

app.post('/api/report/generate', wrap(async (_, res) => {
  const r = await reports.generate();
  res.json(r);
}));

app.get('/api/reports', (_, res) =>
  res.json(
    db.reports
      .map(({ markdown, leads, ...r }) => r)
      .reverse()
  )
);

app.get('/api/reports/:id', wrap((req, res) => {
  const r = db.reports.find((x) => x.id === req.params.id);

  if (!r) {
    throw Object.assign(new Error('Report not found'), { status: 404 });
  }

  res.json(r);
}));

app.get('/api/reports/:id/markdown', wrap((req, res) => {
  const r = db.reports.find((x) => x.id === req.params.id);

  if (!r) {
    throw Object.assign(new Error('Report not found'), { status: 404 });
  }

  res
    .type('text/markdown')
    .set('Content-Disposition', `attachment; filename="report-${r.date}.md"`)
    .send(r.markdown);
}));

let evalRunning = false;

app.post('/api/eval/run', wrap(async (_, res) => {
  if (evalRunning) {
    throw new Error('Evaluation already running');
  }

  evalRunning = true;

  try {
    res.json(await runEval());
  } finally {
    evalRunning = false;
  }
}));

app.get('/api/eval/latest', (_, res) =>
  res.json({
    latest: db.evalRuns[db.evalRuns.length - 1] || null,
    history: db.evalRuns.map((r) => ({
      ranAt: r.ranAt,
      score: r.score,
      scenariosPassed: r.scenariosPassed
    }))
  })
);

async function startServer() {
  await init();

  if (process.env.AUTO_FOLLOWUPS !== 'off') {
    setInterval(() => {
      runFollowups({ respectQuietHours: true }).catch((e) =>
        console.error('followup job', e.message)
      );
    }, 60 * 1000);
  }

  const REPORT_HOUR = Number(process.env.REPORT_HOUR_IST || 18);

  setInterval(async () => {
    if (
      istHour() >= REPORT_HOUR &&
      !db.reports.some((r) => r.date === istDate() && r.scheduled)
    ) {
      try {
        const r = await reports.generate();
        r.scheduled = true;
        await save();
        console.log('Daily report generated', r.date);
      } catch (e) {
        console.error('report job', e.message);
      }
    }
  }, 5 * 60 * 1000);

  const PORT = process.env.PORT || 4000;

  app.listen(PORT, () => {
    console.log(
      `EduNova API on :${PORT} | LLM: ${
        llm.enabled() ? llm.MODEL : 'rule-based (no key)'
      }`
    );
  });
}

if (require.main === module && !process.env.VERCEL) {
  startServer().catch((error) => {
    console.error('Failed to start EduNova API:', error);
    process.exit(1);
  });
}

module.exports = app;
