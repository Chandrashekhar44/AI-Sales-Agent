
const { db, save, id } = require('./db');
const llm = require('./llm');
const { products } = require('./catalog');
const { refreshLead, prodName } = require('./analysis');
const { now } = require('./util');
const { addMsg, log, finish } = require('./agent');

async function createLead(d = {}) {
  if (!d.name) throw new Error('name is required');

  const interest = products.find((p) => p.id === d.interest)?.id;

  const lead = {
    id: id(),
    name: String(d.name).slice(0, 80),
    phone: d.phone || '',
    email: d.email || '',
    source: d.source || 'manual',
    channelPref: d.channelPref || 'whatsapp',
    consent: d.consent !== false,
    consentChannels: d.consentChannels || ['whatsapp', 'email'],
    optedOut: false,
    status: 'new',
    profile: interest ? { product_interest: interest } : {},
    objections: [],
    signals: {
      pricing: false,
      ready: false,
      negatives: 0,
      paymentLinkSent: false
    },
    flags: {},
    intent: null,
    sentiment: 'neutral',
    score: 0,
    followupCount: 0,
    createdAt: now(),
    lastContactAt: null,
    lastInboundAt: null,
    isEval: !!d.isEval
  };

  db.leads.push(lead);
  log('lead_ingested', lead.id, { source: lead.source });
  refreshLead(lead);
  await save();

  return lead;
}

const view = (l) => {
  const { _tools, ...rest } = l;
  return rest;
};

async function outreach(leadId) {
  const lead = db.leads.find((l) => l.id === leadId);

  if (!lead) throw new Error('Lead not found');

  if (!lead.consent || lead.optedOut) {
    throw new Error('Lead has not given consent / has opted out');
  }

  const first = lead.name.split(' ')[0];
  const p = prodName(lead);

  let text = `Hi ${first}! This is Aria from EduNova. ${p ? `You showed interest in our ${p} course — ` : ''}I'd love to help you pick the right path. What are you hoping to achieve with your upskilling? (Reply STOP to opt out)`;

  let meta = {
    mode: 'rule-based',
    model: 'rules-v1',
    latencyMs: 0,
    tokensIn: 0,
    tokensOut: 0,
    cost: 0,
    tools: [],
    flags: [],
    outreach: true
  };

  if (llm.enabled() && !db.settings.failureMode) {
    try {
      const t0 = Date.now();

      const r = await llm.text(
        'You are Aria, an admissions counsellor at EduNova (Indian online tech academy). Write ONE short, friendly first-touch WhatsApp message (max 45 words) to a lead who enquired. Personalise using the context. Ask exactly one open question about their goal. End with "(Reply STOP to opt out)". Do not quote prices.',
        `Lead: ${lead.name}. Source: ${lead.source}. Interest: ${p || 'unknown'}.`
      );

      text = r.text;

      meta = {
        ...meta,
        mode: 'claude',
        model: llm.MODEL,
        latencyMs: Date.now() - t0,
        tokensIn: r.usage.in,
        tokensOut: r.usage.out,
        cost: llm.cost(r.usage)
      };
    } catch (e) {
      meta.fallback = true;
      meta.error = e.message;
      log('llm_failure', lead.id, { error: e.message });
    }
  }

  lead.lastContactAt = now();

  return finish(lead, text, meta, lead.channelPref);
}

async function convert(leadId) {
  const lead = db.leads.find((l) => l.id === leadId);

  if (!lead) throw new Error('Lead not found');

  if (lead.status !== 'payment_pending') {
    throw new Error('No payment link pending for this lead');
  }

  lead.status = 'converted';
  lead.convertedAt = now();

  log('converted', lead.id, { amount: lead.amount });

  addMsg(
    lead,
    'agent',
    'Payment received — welcome to EduNova! 🎉 Your seat is confirmed. Batch details and onboarding kit are on their way.',
    lead.lastInboundChannel || lead.channelPref,
    { mode: 'system' }
  );

  refreshLead(lead);
  await save();

  return lead;
}

const PERSONAS = [
  {
    name: 'Aarav Sharma',
    phone: '+91 90000 00001',
    interest: 'fsd',
    source: 'Instagram ad',
    say: [
      'Hi, I want to switch career to web development. I am a fresher',
      "What's the fee for the full stack course?",
      'Sounds good, send me the payment link'
    ],
    pay: true
  },
  {
    name: 'Meera Nair',
    phone: '+91 90000 00002',
    interest: 'ds',
    source: 'Website form',
    say: [
      "I'm interested in data science",
      'Hmm, it is quite expensive. I need to think about it'
    ]
  },
  {
    name: 'Rohan Gupta',
    phone: '+91 90000 00003',
    interest: 'aiml',
    source: 'Webinar',
    say: [
      'How is your AI course better than Coursera?',
      'Can you give me 40% discount on it?'
    ]
  },
  {
    name: 'Sneha Reddy',
    phone: '+91 90000 00004',
    interest: 'uiux',
    source: 'Referral',
    say: [
      'Hi',
      "I'm a complete beginner and want to learn UI UX design",
      'My budget is 15k'
    ]
  },
  {
    name: 'Vikram Singh',
    phone: '+91 90000 00005',
    interest: 'dm',
    source: 'Google ad',
    say: [
      'Not interested, I already joined another institute'
    ]
  },
  {
    name: 'Kabir Khan',
    phone: '+91 90000 00006',
    interest: 'fsd',
    source: 'Website form',
    say: [
      'Please stop messaging me'
    ]
  },
  {
    name: 'Divya Menon',
    phone: '+91 90000 00007',
    interest: 'aiml',
    source: 'Webinar',
    say: [
      'I am interested in the AI course, my budget is 50k',
      'I will talk to my parents and decide'
    ]
  }
];

module.exports = {
  createLead,
  outreach,
  convert,
  view,
  PERSONAS
};
