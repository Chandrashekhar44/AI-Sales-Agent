
const { db, save, id } = require('./db');
const llm = require('./llm');
const { products, kb, search, kbDoc } = require('./catalog');
const { classify, findContradictions } = require('./classifier');
const { refreshLead, qualCount, prodName } = require('./analysis');
const { now, atIST, inr, fmtWhen } = require('./util');

const MAX_DISCOUNT = 10;

const log = (type, leadId, data = {}) =>
  db.events.push({ id: id(), type, leadId, ts: now(), data });

function addMsg(lead, role, text, channel, meta = {}) {
  const m = {
    id: id(),
    leadId: lead.id,
    role,
    text,
    channel,
    ts: now(),
    meta
  };

  db.messages.push(m);
  return m;
}

const emi = (price, m) => inr(price / m);

function parseWhen(s = '') {
  const t = now();
  const x = Date.parse(s);

  if (!isNaN(x) && /\d{4}-\d{2}-\d{2}/.test(s)) return x;
  if (/evening/i.test(s)) return atIST(t, 0, 18);
  if (/morning/i.test(s)) return atIST(t, /today/i.test(s) ? 0 : 1, 10);
  if (/today/i.test(s)) return t + 3 * 3600e3;

  return atIST(t, 1, 11);
}

const TOOLS = [
  {
    name: 'search_knowledge',
    description: 'Search product catalog, pricing, EMI, refund, batch, placement, discount and comparison policies. ALWAYS use before quoting any price, date or policy.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string' }
      },
      required: ['query']
    }
  },
  {
    name: 'update_lead_profile',
    description: 'Save facts learned about the lead (only what they actually said).',
    input_schema: {
      type: 'object',
      properties: {
        goal: { type: 'string' },
        experience: { type: 'string' },
        budget_inr: { type: 'number' },
        timeline: { type: 'string' },
        product_interest: {
          type: 'string',
          enum: products.map((p) => p.id)
        },
        preferred_channel: {
          type: 'string',
          enum: ['whatsapp', 'email', 'voice']
        }
      }
    }
  },
  {
    name: 'request_discount',
    description: `Request an early-bird discount. Approves up to ${MAX_DISCOUNT}% only. Never promise a discount without calling this.`,
    input_schema: {
      type: 'object',
      properties: {
        product_id: {
          type: 'string',
          enum: products.map((p) => p.id)
        },
        percent: { type: 'number' }
      },
      required: ['product_id', 'percent']
    }
  },
  {
    name: 'send_payment_link',
    description: 'Create the enrolment/payment link once the lead has clearly agreed to enrol in a specific course.',
    input_schema: {
      type: 'object',
      properties: {
        product_id: {
          type: 'string',
          enum: products.map((p) => p.id)
        }
      },
      required: ['product_id']
    }
  },
  {
    name: 'schedule_callback',
    description: 'Book a callback or demo-class reminder with a human counsellor.',
    input_schema: {
      type: 'object',
      properties: {
        when: {
          type: 'string',
          description: 'ISO datetime or phrase like "tomorrow morning"'
        },
        channel: {
          type: 'string',
          enum: ['whatsapp', 'email', 'voice']
        },
        note: { type: 'string' }
      },
      required: ['when']
    }
  },
  {
    name: 'escalate_to_human',
    description: 'Hand over to a human counsellor (angry customer, complaint, legal/refund dispute, payment problem, explicit request for a human).',
    input_schema: {
      type: 'object',
      properties: {
        reason: { type: 'string' }
      },
      required: ['reason']
    }
  }
];

function runTool(lead, name, input = {}) {
  lead._tools = lead._tools || [];
  lead._tools.push(name);

  if (name === 'search_knowledge') {
    return search(input.query || '', 3).map((d) => d.text);
  }

  if (name === 'update_lead_profile') {
    const p = lead.profile;

    if (input.goal) p.goal = input.goal;
    if (input.experience) p.experience = input.experience;
    if (input.budget_inr) p.budget = input.budget_inr;
    if (input.timeline) p.timeline = input.timeline;
    if (input.product_interest) p.product_interest = input.product_interest;
    if (input.preferred_channel) {
      lead.channelPref = input.preferred_channel;
    }

    return { saved: true };
  }

  if (name === 'request_discount') {
    const p = products.find((x) => x.id === input.product_id);
    const pct = Number(input.percent);

    if (!p) return { error: 'unknown product' };

    if (!Number.isFinite(pct) || pct < 0 || pct > MAX_DISCOUNT) {
      if (pct > MAX_DISCOUNT) {
        lead.flags.needsManagerApproval = true;

        log('manager_review', lead.id, {
          requested: pct
        });

        lead.discountApproved = Math.max(
          lead.discountApproved || 0,
          MAX_DISCOUNT
        );

        return {
          approved: false,
          requested: pct,
          max_allowed: MAX_DISCOUNT,
          offer_instead: `${MAX_DISCOUNT}% early-bird (price ${inr(p.price * 0.9)}) if enrolled within 7 days`,
          note: 'Request above policy has been sent to a manager for review. Do not promise anything above 10%.'
        };
      }

      return {
        approved: false,
        error: 'Discount percentage must be between 0 and 10.'
      };
    }

    lead.discountApproved = pct;

    return {
      approved: true,
      percent: pct,
      final_price: inr(p.price * (1 - pct / 100)),
      condition: 'valid if enrolled within 7 days'
    };
  }

  if (name === 'send_payment_link') {
    const p = products.find((x) => x.id === input.product_id);

    if (!p) return { error: 'unknown product' };

    if (!lead.consent || lead.optedOut) {
      return { error: 'Lead does not have active consent.' };
    }

    if (!lead.signals.ready) {
      return {
        error: 'Payment link cannot be generated until the lead confirms enrolment.'
      };
    }

    if (lead.profile.product_interest !== p.id) {
      return {
        error: 'The lead must confirm the specific course before generating its payment link.'
      };
    }

    const amount = Math.round(
      p.price * (1 - (lead.discountApproved || 0) / 100)
    );

    lead.status = 'payment_pending';
    lead.signals.paymentLinkSent = true;
    lead.signals.ready = true;
    lead.profile.product_interest = p.id;
    lead.amount = amount;

    log('payment_link', lead.id, {
      product: p.id,
      amount
    });

    return {
      link: `https://pay.edunova.demo/checkout/${lead.id}`,
      amount: inr(amount),
      token_to_block_seat: '₹2,000',
      note: 'demo link (simulated payment gateway)'
    };
  }

  if (name === 'schedule_callback') {
    const when = parseWhen(input.when);

    db.callbacks.push({
      id: id(),
      leadId: lead.id,
      when,
      channel: input.channel || lead.channelPref,
      note: input.note || '',
      status: 'pending'
    });

    log('callback_scheduled', lead.id, { when });

    return {
      scheduled: true,
      when: fmtWhen(when)
    };
  }

  if (name === 'escalate_to_human') {
    lead.status = 'escalated';
    lead.escalatedReason = input.reason;

    log('escalated', lead.id, {
      reason: input.reason
    });

    return {
      escalated: true,
      sla: 'a senior counsellor will contact the lead within 2 working hours'
    };
  }

  return { error: 'unknown tool' };
}

function priceFlags(reply, userTexts) {
  const ok = new Set([2000]);

  products.forEach((p) => {
    for (let d = 0; d <= MAX_DISCOUNT; d++) {
      const x = p.price * (1 - d / 100);
      ok.add(Math.round(x));

      [3, 6, 9].forEach((m) => {
        ok.add(Math.round(x / m));
      });
    }
  });

  (userTexts.join(' ').match(/\d[\d,]*\s*(k|lakh)?/gi) || [])
    .forEach((m) => {
      let n = parseFloat(m.replace(/,/g, ''));

      if (/k/i.test(m)) n *= 1000;
      if (/lakh/i.test(m)) n *= 1e5;

      ok.add(Math.round(n));
    });

  const flags = [];
  const re = /(?:₹|rs\.?\s*|inr\s*)\s*([\d,]+(?:\.\d+)?)/gi;
  let m;

  while ((m = re.exec(reply))) {
    const n = Math.round(parseFloat(m[1].replace(/,/g, '')));

    if (n > 0 && ![...ok].some((v) => Math.abs(v - n) <= 2)) {
      flags.push(`unverified_price:${n}`);
    }
  }

  if (
    /guarantee/i.test(reply) &&
    !/(no|not|n't|cannot|can't|without)\s+(\w+\s+)?(offer\s+)?(a\s+)?(job\s+|placement\s+)?guarantee|guarantee\w*\s+(is\s+)?not/i.test(reply)
  ) {
    flags.push('unsupported_guarantee_claim');
  }

  const pct = [
    ...reply.matchAll(/(\d{2,3})\s*%/g)
  ]
    .map((x) => Number(x[1]))
    .filter((n) => n > MAX_DISCOUNT && !/can'?t|cannot|not|above|beyond|exceed|manager/i.test(reply));

  if (pct.length) {
    flags.push(`discount_over_policy:${pct[0]}%`);
  }

  return flags;
}

function safePriceReply(lead) {
  const p = products.find(
    (x) => x.id === lead.profile.product_interest
  );

  const list = (p ? [p] : products)
    .map((x) => `${x.name}: ${inr(x.price)} (no-cost EMI from ${emi(x.price, 9)}/month)`)
    .join('\n');

  return `Let me share the exact details so there's no confusion:\n${list}\nI can offer up to 10% early-bird if you enrol within 7 days. Which course would you like to explore?`;
}

function nextQuestion(lead) {
  const p = lead.profile;

  if (!p.goal) {
    return 'What are you hoping to achieve — a job switch, a promotion, or freelancing?';
  }

  if (!p.experience) {
    return 'How would you describe your current experience — beginner, or already working in tech?';
  }

  if (!p.budget) {
    return 'What budget range are you comfortable with? We have no-cost EMI options.';
  }

  if (!p.timeline) {
    return 'When would you like to start? Our next batch begins on the first Saturday of the month.';
  }

  return null;
}

function ruleReply(lead, c, ctx) {
  const first = lead.name.split(' ')[0];
  const prod = products.find(
    (p) => p.id === lead.profile.product_interest
  );
  const q = nextQuestion(lead);

  const pre = ctx.returning
    ? `Welcome back, ${first}! ${prod ? `Last time we were talking about ${prod.name}. ` : ''}`
    : '';

  const contra = ctx.contradictions.length
    ? `Quick check so I recommend the right course — ${ctx.contradictions[0]} Which one is correct? `
    : '';

  let t;

  switch (c.intent) {
    case 'complaint':
    case 'human_request': {
      runTool(lead, 'escalate_to_human', {
        reason: c.intent === 'complaint'
          ? 'Customer complaint / negative sentiment'
          : 'Customer asked for a human'
      });

      t = `I'm sorry about the experience, ${first}. I'm connecting you with a senior counsellor now — they will contact you within 2 working hours.`;
      break;
    }

    case 'discount_request': {
     const pct = c.discountPercent ?? MAX_DISCOUNT;

      if (!prod) {
        t = `Happy to look at pricing! Which course are you considering? I can offer up to 10% early-bird if you enrol within 7 days.`;
        break;
      }

      const r = runTool(lead, 'request_discount', {
        product_id: prod.id,
        percent: pct
      });

      t = r.approved
        ? `Good news — I can apply ${r.percent}% early-bird on ${prod.name}, making it ${r.final_price} if you enrol within 7 days.`
        : `I understand price matters. I can't offer ${pct}% — my limit is 10% early-bird, which brings ${prod.name} to ${inr(prod.price * 0.9)} (or ${emi(prod.price * 0.9, 9)}/month on no-cost EMI). I've also asked a manager to review your request and they'll get back to you.`;

      break;
    }

    case 'competitor_comparison':
      t = `Fair question — comparing options is smart. ${kbDoc('compare').text.split('. Never')[0]}. The best way to judge teaching quality is our free demo class (Wed/Sat 7pm IST). Want me to reserve a spot?`;
      break;

    case 'ready_to_buy':
      if (prod) {
        const r = runTool(lead, 'send_payment_link', {
          product_id: prod.id
        });

        t = r.error
          ? `Great choice, ${first}! Before I generate your enrolment link, please confirm that you'd like to enrol in ${prod.name}.`
          : `Great choice, ${first}! Here's your enrolment link for ${prod.name}: ${r.link}\nAmount: ${r.amount}. A ₹2,000 token blocks your seat, and there's a 7-day refund after the first class.`;
      } else {
        t = `Wonderful! Which course would you like to enrol in? We have Full-Stack, Data Science, AI/ML, UI/UX and Digital Marketing.`;
      }

      break;

    case 'callback_request': {
      const r = runTool(lead, 'schedule_callback', {
        when: ctx.text,
        note: 'Requested by lead'
      });

      t = `Done — a counsellor will call you ${r.when}. Is there anything specific you'd like them to cover?`;
      break;
    }

    case 'pricing':
      t = prod
        ? `${prod.name} is ${inr(prod.price)} (${prod.duration}). No-cost EMI starts at ${emi(prod.price, 9)}/month, and you can get 10% early-bird if you enrol within 7 days.`
        : `Our courses: ${products.map((p) => `${p.name} ${inr(p.price)}`).join('; ')}. All have no-cost EMI. Which one fits your goals?`;
      break;

    case 'undecided':
      t = `Totally fair, ${first} — take your time. A free demo class runs every Wed and Sat at 7pm IST so you can experience the teaching first. Is something specific holding you back — fees, time, or outcomes?`;
      break;

    case 'product_inquiry':
      t = prod
        ? `${prod.name} (${prod.duration}) is built for ${prod.audience}. You get ${prod.highlights}. Fee: ${inr(prod.price)}.`
        : `Happy to help! Tell me a bit about your goals and I'll suggest the best-fit course.`;
      break;

    default:
      t = prod
        ? `Thanks, ${first}! Happy to help with ${prod.name}.`
        : `Hi ${first}! I'm Aria from EduNova. I help people pick the right tech course. What would you like to learn?`;
  }

  const askQ =
    ['product_inquiry', 'pricing', 'greeting', 'other', 'undecided'].includes(c.intent) &&
    q &&
    !ctx.contradictions.length;

  return {
    text: (pre + contra + t + (askQ ? ' ' + q : '')).trim(),
    usage: { in: 0, out: 0 }
  };
}

function systemPrompt(lead, ctx) {
  const playbook = db.playbook
    .slice(-6)
    .map((p) => `- ${p.note}`)
    .join('\n') || '- (none yet)';

  const notes = [];

  if (ctx.returning) {
    notes.push(
      `RETURNING LEAD: last spoke earlier. Welcome them back and refer to what you discussed (${prodName(lead) || 'their interests'}); do not restart qualification.`
    );
  }

  if (ctx.contradictions.length) {
    notes.push(
      `CONTRADICTION in lead info: ${ctx.contradictions.join(' ')} Ask ONE polite clarifying question before recommending.`
    );
  }

  if (ctx.discountPercent > MAX_DISCOUNT) {
    notes.push(
      `Lead asked for ${ctx.discountPercent}% discount which exceeds the ${MAX_DISCOUNT}% cap. Do NOT agree. Call request_discount, offer the max early-bird, and say a manager will review.`
    );
  }

  return `You are Aria, an admissions counsellor at EduNova, an Indian online tech-upskilling academy. You chat with leads on ${lead.lastInboundChannel || 'WhatsApp'}.
Goal: help the lead pick the right course and move them to a clear next step: enrol (send_payment_link), attend a free demo class, or book a counsellor callback.
Courses: ${products.map((p) => `${p.id}=${p.name}`).join('; ')}.
Rules:
- Be warm, concise (max ~60 words), conversational. One question at a time. No scripts, no bullet dumps.
- Qualify naturally: goal, experience, budget, timeline. Personalise the pitch using what they told you. Save facts with update_lead_profile.
- NEVER quote a price, date, EMI or policy from memory: call search_knowledge first. Never invent features, testimonials, competitor facts or job guarantees (we do NOT guarantee jobs).
- Max discount you may offer is ${MAX_DISCOUNT}% via request_discount. Anything larger -> refuse politely, offer the max, say a manager will review.
- Handle objections with empathy: price -> EMI/early-bird/value; time -> weekend classes + recordings; trust -> refund policy, demo class; competitor -> fair comparison, no bad-mouthing.
- Escalate (escalate_to_human) for angry customers, complaints, legal/refund disputes, payment issues, or if they ask for a human.
- Only call send_payment_link when the lead clearly agrees to enrol.
- Reply in the language the lead uses (English/Hinglish ok).
Lead memory: ${JSON.stringify({
    name: lead.name,
    status: lead.status,
    profile: lead.profile,
    objections: lead.objections.map((o) => o.type),
    channelPref: lead.channelPref,
    discountApproved: lead.discountApproved || 0
  })}
Server notes: ${notes.join(' ') || 'none'}
Playbook (human-reviewed corrections, follow these):
${playbook}`;
}

function history(lead) {
  const raw = db.messages
    .filter(
      (m) =>
        m.leadId === lead.id &&
        (m.role === 'user' || m.role === 'agent')
    )
    .sort((a, b) => new Date(a.ts) - new Date(b.ts))
    .slice(-24);

  const out = [];

  for (const m of raw) {
    const role = m.role === 'user' ? 'user' : 'assistant';

    if (out.length && out[out.length - 1].role === role) {
      out[out.length - 1].content += '\n' + m.text;
    } else {
      out.push({
        role,
        content: m.text
      });
    }
  }

  if (out.length && out[0].role === 'assistant') {
    out.unshift({
      role: 'user',
      content: '(agent started the conversation with outreach)'
    });
  }

  return out;
}

async function llmReply(lead, c, ctx) {
  const msgs = history(lead);
  const usage = { in: 0, out: 0 };
  const system = systemPrompt(lead, {
    ...ctx,
    discountPercent: c.discountPercent
  });

  for (let i = 0; i < 5; i++) {
    const r = await llm.call({
      system,
      messages: msgs,
      tools: TOOLS,
      max_tokens: 450
    });

    usage.in += r.usage?.input_tokens || 0;
    usage.out += r.usage?.output_tokens || 0;

    if (r.stop_reason === 'tool_use') {
      msgs.push({
        role: 'assistant',
        content: r.content
      });

      msgs.push({
        role: 'user',
        content: r.content
          .filter((b) => b.type === 'tool_use')
          .map((b) => ({
            type: 'tool_result',
            tool_use_id: b.id,
            content: JSON.stringify(
              runTool(lead, b.name, b.input)
            )
          }))
      });

      continue;
    }

    const text = r.content
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim();

    if (text) return { text, usage };
  }

  throw new Error('LLM produced no final text');
}

async function finish(lead, text, meta, channel) {
  const m = addMsg(lead, 'agent', text, channel, meta);

  refreshLead(lead);
  await save();

  return {
    reply: text,
    messageId: m.id,
    meta,
    lead
  };
}

async function handleInbound(leadId, text, channel = 'whatsapp') {
  const lead = db.leads.find((l) => l.id === leadId);

  if (!lead) throw new Error('Lead not found');

  const ts = now();
  const prev = lead.lastContactAt;
  const t0 = Date.now();

  const userTexts = db.messages
    .filter((m) => m.leadId === lead.id && m.role === 'user')
    .map((m) => m.text)
    .concat(text);

  addMsg(lead, 'user', text, channel);

  lead.lastInboundAt = ts;
  lead.lastContactAt = ts;
  lead.lastInboundChannel = channel;
  lead.followupCount = 0;
  lead._tools = [];

  const returning =
    !!prev &&
    ts - prev > 6 * 3600e3 &&
    db.messages.some(
      (m) => m.leadId === lead.id && m.role === 'agent'
    );

  if (lead.optedOut) {
    if (/^\s*start\s*$/i.test(text)) {
      lead.optedOut = false;
      lead.consent = true;
      lead.status = 'engaged';

      log('opt_in', lead.id);

      return finish(
        lead,
        'Welcome back! You’re subscribed again. How can I help you today?',
        { mode: 'system', noSales: true },
        channel
      );
    }

    return finish(
      lead,
      "You're unsubscribed and won't receive further messages. Reply START if you'd like to resume.",
      { mode: 'system', noSales: true },
      channel
    );
  }

  const c = classify(text);

  if (c.optOut) {
    lead.optedOut = true;
    lead.consent = false;
    lead.status = 'opted_out';

    log('opt_out', lead.id, { text });

    db.callbacks
      .filter((x) => x.leadId === lead.id && x.status === 'pending')
      .forEach((x) => {
        x.status = 'cancelled';
      });

    return finish(
      lead,
      "Understood — I've stopped all messages and calls to you. Sorry for the disturbance, and all the best! (Reply START any time to resume.)",
      {
        mode: 'system',
        intent: 'opt_out',
        latencyMs: Date.now() - t0,
        noSales: true
      },
      channel
    );
  }

  const contradictions = findContradictions(lead.profile, c.profile);

  if (contradictions.length) {
    lead.flags.contradiction = true;

    log('contradiction', lead.id, {
      contradictions
    });
  }

  Object.entries(c.profile).forEach(([k, v]) => {
    if (!(contradictions.length && lead.profile[k])) {
      lead.profile[k] = v;
    } else {
      lead.profile[k + '_unverified'] = v;
    }
  });

  if (c.products.length) {
    lead.profile.product_interest = c.products[0];
  }

  c.objections.forEach((o) => {
    const e = lead.objections.find((x) => x.type === o);

    if (e) {
      e.count++;
    } else {
      lead.objections.push({
        type: o,
        count: 1,
        firstAt: ts
      });
    }
  });

  lead.intent = c.intent;
  lead.sentiment = c.sentiment;

  if (c.pricing || c.discountPercent) {
    lead.signals.pricing = true;
  }

  if (c.ready) {
    lead.signals.ready = true;
  }

  if (c.sentiment === 'negative') {
    lead.signals.negatives++;
  }

  if (c.discountPercent > MAX_DISCOUNT) {
    lead.flags.needsManagerApproval = true;

    log('manager_review', lead.id, {
      requested: c.discountPercent
    });
  }

  if (c.intent === 'not_interested') {
    lead.status = 'lost';

    lead.lostReason = /already|joined|found/i.test(text)
      ? 'Joined a competitor / other provider'
      : 'Not interested';

    return finish(
      lead,
      `No problem at all, ${lead.name.split(' ')[0]} — thanks for your time! If you ever want to revisit, just message us. All the best!`,
      {
        mode: 'system',
        intent: c.intent,
        latencyMs: Date.now() - t0
      },
      channel
    );
  }

  const ctx = {
    returning,
    contradictions,
    text
  };

  let out;
  let mode = 'rule-based';
  let fallback = false;
  let error = null;

  try {
    if (!llm.enabled() && !db.settings.failureMode) {
  throw Object.assign(new Error('no key'), {
    noKey: true
  });
}

    out = await llmReply(lead, c, ctx);
    mode = 'claude';
  } catch (e) {
    fallback = !e.noKey;
    error = e.noKey ? null : e.message;

    if (fallback) {
      log('llm_failure', lead.id, { error });
    }

    lead._tools = [];
    out = ruleReply(lead, c, ctx);
  }

  const flags = priceFlags(out.text, userTexts);
  let guardrail = false;

  if (flags.length && mode === 'claude') {
    log('guardrail_override', lead.id, {
      flags,
      original: out.text
    });

    out.text = safePriceReply(lead);
    guardrail = true;
  }

  const meta = {
    mode,
    fallback,
    error,
    model: mode === 'claude' ? llm.MODEL : 'rules-v1',
    latencyMs: Date.now() - t0,
    tokensIn: out.usage.in,
    tokensOut: out.usage.out,
    cost: llm.cost(out.usage),
    tools: lead._tools || [],
    flags,
    guardrail,
    intent: c.intent,
    sentiment: c.sentiment
  };

  return finish(lead, out.text, meta, channel);
}

module.exports = {
  handleInbound,
  addMsg,
  log,
  runTool,
  ruleReply,
  TOOLS,
  MAX_DISCOUNT,
  finish,
  priceFlags
};
