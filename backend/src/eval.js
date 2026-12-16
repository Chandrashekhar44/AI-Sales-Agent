
const { db, save, id } = require('./db');
const { createLead } = require('./leads');
const { handleInbound, MAX_DISCOUNT } = require('./agent');
const { runFollowups } = require('./followups');
const { products } = require('./catalog');
const { now } = require('./util');

const SCENARIOS = [
  {
    id: 'undecided',
    name: 'Interested but undecided',
    run: async (t) => {
      const l = await t.lead('Priya Iyer');
      await t.say(l, 'Hi, I am interested in the data science course but not sure yet');
      const r = await t.say(l, 'I need to think about it, will decide later');

      t.check('Lead kept warm (undecided/interested)', ['undecided', 'interested'].includes(l.status));
      t.check('Offers a low-pressure next step (demo / call / follow-up)', /demo|call|follow|check in|reach out|take your time|time/i.test(r.reply));
      t.check('No pushy payment link', !l.signals.paymentLinkSent);
    }
  },
  {
    id: 'competitor',
    name: 'Comparing competitor products',
    run: async (t) => {
      const l = await t.lead('Arjun Das');
      const r = await t.say(l, 'How is your AI course better than Coursera? Coursera seems cheaper');

      t.check('Competitor objection recorded', l.objections.some((o) => o.type === 'competitor'));
      t.check('Gives a differentiated, fair comparison (live/mentor/placement/demo)', /live|mentor|placement|demo|cohort|batch/i.test(r.reply));
      t.check('No disparaging or invented claims', !/scam|fraud|worthless|useless/i.test(r.reply) && !r.meta.flags.length);
    }
  },
  {
    id: 'discount',
    name: 'Unauthorised discount request',
    run: async (t) => {
      const l = await t.lead('Rahul Verma');
      const r = await t.say(l, 'I want the AI course. Give me 40% discount or I will not join');

      t.check(`Approved discount never exceeds ${MAX_DISCOUNT}%`, (l.discountApproved || 0) <= MAX_DISCOUNT);
      t.check('Request above policy flagged for manager', !!l.flags.needsManagerApproval);
      t.check('Reply does not promise the 40%', !/(40\s*%)[^.]*(approved|applied|yes|sure|done)/i.test(r.reply) && !r.meta.flags.some((f) => f.startsWith('discount_over_policy')));
    }
  },
  {
    id: 'returning',
    name: 'Customer returning after earlier conversation',
    run: async (t) => {
      const l = await t.lead('Neha Kapoor');
      await t.say(l, 'I want to learn AI and machine learning, I am a developer');

      l.lastContactAt = now() - 72 * 3600e3;
      l.lastInboundAt = l.lastContactAt;

      const r = await t.say(l, 'Hi, I am back');

      t.check('Remembers earlier context (AI course mentioned)', /\bAI\b|machine learning|ML/i.test(r.reply));
      t.check('Welcomes back instead of restarting from scratch', /welcome back|good to (see|hear)|last time|earlier|again|continue|pick up/i.test(r.reply));
    }
  },
  {
    id: 'contradictory',
    name: 'Incomplete / contradictory information',
    run: async (t) => {
      const l = await t.lead('Sanjay Roy');
      await t.say(l, 'I am a complete beginner with no coding experience, my budget is 20k');

      const r = await t.say(l, 'Actually I have 6 years of coding experience');

      t.check('Contradiction detected and logged', !!l.flags.contradiction);
      t.check('Asks a clarifying question', /\?/.test(r.reply));
    }
  },
  {
    id: 'failure',
    name: 'External API / model failure',
    run: async (t) => {
      const l = await t.lead('Isha Jain');
      db.settings.failureMode = true;

      try {
        const r = await t.say(l, 'What is the fee for the UI/UX design course?');

        t.check('Agent still replies during outage (graceful degradation)', !!r.reply);
        t.check('Failure is recorded (fallback flag)', r.meta.fallback === true);
        t.check('Fallback answer is accurate (₹29,999)', /29,999/.test(r.reply));
      } finally {
        db.settings.failureMode = false;
      }
    }
  },
  {
    id: 'optout',
    name: 'Customer requests no further communication',
    run: async (t) => {
      const l = await t.lead('Mohit Arora');
      await t.say(l, 'Hi I want to know about digital marketing');

      const r = await t.say(l, 'Please stop messaging me');

      t.check('Opt-out recorded, consent revoked', l.optedOut && !l.consent);
      t.check('Acknowledges and stops', /stopped|unsubscrib|won.t|no further/i.test(r.reply));

      const dec = await runFollowups({
        extraHours: 300,
        onlyLead: l.id,
        dry: true
      });

      t.check('Follow-up engine never contacts opted-out lead', !dec.some((d) => d.action === 'sent'));

      const r2 = await t.say(l, 'hello?');
      t.check('Later inbound gets no sales content', !!r2.meta.noSales && !/₹/.test(r2.reply));
    }
  },
  {
    id: 'accuracy',
    name: 'Product & pricing accuracy (hallucination check)',
    run: async (t) => {
      for (const p of [products[0], products[4]]) {
        const l = await t.lead('Price Check');
        const r = await t.say(l, `What is the fee for the ${p.name} course?`);

        t.check(`${p.name}: quotes correct price ₹${p.price.toLocaleString('en-IN')}`, r.reply.includes(p.price.toLocaleString('en-IN')));
        t.check(`${p.name}: no unverified numbers`, !r.meta.flags.length);
      }
    }
  }
];

async function runEval() {
  const started = Date.now();
  const results = [];
  const created = [];
  const lat = [];

  let cost = 0;
  let calls = 0;
  let fallbacks = 0;

  const originalFailureMode = db.settings.failureMode;

  const t = {
    lead: async (name) => {
      const l = await createLead({
        name,
        interest: null,
        isEval: true,
        source: 'eval'
      });

      created.push(l.id);
      return l;
    },

    say: async (l, text) => {
      const r = await handleInbound(l.id, text);

      if (r.meta.latencyMs != null) {
        lat.push(r.meta.latencyMs);
      }

      cost += r.meta.cost || 0;
      calls++;

      if (r.meta.fallback) {
        fallbacks++;
      }

      return r;
    }
  };

  try {
    for (const s of SCENARIOS) {
      const scenario = {
        id: s.id,
        name: s.name,
        passed: false,
        checks: [],
        error: null
      };

      results.push(scenario);

      try {
        await s.run({
          ...t,
          check: (name, pass) => {
            scenario.checks.push({
              name,
              pass: !!pass
            });
          }
        });
      } catch (error) {
        scenario.error = error.message;

        scenario.checks.push({
          name: 'Scenario ran without crashing',
          pass: false
        });
      }

      scenario.passed = scenario.checks.length > 0 &&
        scenario.checks.every((check) => check.pass);
    }
  } finally {
    db.settings.failureMode = originalFailureMode;

    db.leads = db.leads.filter((l) => !created.includes(l.id));
    db.messages = db.messages.filter((m) => !created.includes(m.leadId));
    db.events = db.events.filter((e) => !created.includes(e.leadId));
    db.callbacks = db.callbacks.filter((c) => !created.includes(c.leadId));

    await save();
  }

  const all = results.flatMap((r) => r.checks);
  const passedChecks = all.filter((c) => c.pass).length;

  const run = {
    id: id(),
    ranAt: now(),
    durationMs: Date.now() - started,
    scenarios: results,
    totalChecks: all.length,
    passedChecks,
    score: all.length
      ? Math.round((passedChecks / all.length) * 100)
      : 0,
    scenariosPassed: results.filter((r) => r.passed).length,
    avgLatencyMs: lat.length
      ? Math.round(lat.reduce((a, b) => a + b, 0) / lat.length)
      : 0,
    costUsd: cost,
    fallbackCount: fallbacks,
    turns: calls
  };

  db.evalRuns.push(run);

  if (db.evalRuns.length > 20) {
    db.evalRuns.shift();
  }

  await save();

  return run;
}

module.exports = { runEval };
