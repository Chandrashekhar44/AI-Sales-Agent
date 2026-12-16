
const { db, save } = require('./db');
const llm = require('./llm');
const { products } = require('./catalog');
const { TERMINAL, prodName } = require('./analysis');
const { now, istHour, inr } = require('./util');
const { log, finish } = require('./agent');
const WAIT_H = [24, 48, 96];
const MAX_FOLLOWUPS = 3;
const STOP = ' (Reply STOP to opt out)';

function template(lead) {
  const first = lead.name.split(' ')[0];
  const p = products.find((x) => x.id === lead.profile.product_interest);
  const obj = lead.objections.map((o) => o.type);
  const n = lead.followupCount + 1;

  if (n >= 3) return `Hi ${first}, last note from me — seats for the next batch are filling up. If the timing isn't right, no worries at all; I'll step back.`;
  if (obj.includes('price') && p) return `Hi ${first}, thinking about your concern on fees — ${p.name} has no-cost EMI from ${inr(p.price / 9)}/month plus 10% early-bird if you enrol within 7 days. Want me to share the details?`;
  if (obj.includes('needs_approval')) return `Hi ${first}, would your family like to join our free demo class (Wed/Sat 7pm IST)? It makes the decision easier. Shall I save you a spot?`;
  if (obj.includes('need_to_think') || obj.includes('competitor')) return `Hi ${first}, no pressure — sharing that our free demo class runs this Wednesday/Saturday at 7pm IST so you can judge the teaching yourself. Shall I reserve a seat?`;
  if (p) return `Hi ${first}, following up on ${p.name}. The next batch starts on the first Saturday of the month. Would a quick call help answer any questions?`;
  return `Hi ${first}, just checking in — what would you like to achieve with upskilling? Happy to suggest the best-fit course.`;
}

async function compose(lead) {
  let text = template(lead) + STOP;
  let meta = {
    mode: 'rule-based',
    model: 'rules-v1',
    latencyMs: 0,
    tokensIn: 0,
    tokensOut: 0,
    cost: 0,
    tools: [],
    flags: [],
    followup: true
  };

  if (llm.enabled() && !db.settings.failureMode) {
    try {
      const t0 = Date.now();
      const recent = db.messages
        .filter((m) => m.leadId === lead.id)
        .slice(-8)
        .map((m) => `${m.role}: ${m.text}`)
        .join('\n');

      const r = await llm.text(
        'You are Aria from EduNova. Write ONE short follow-up message (max 50 words) to a lead who went quiet. Reference their specific situation and objections, add one helpful new angle (EMI, free demo class Wed/Sat 7pm IST, early-bird 10%, batch start), one soft call to action, no pressure, no invented prices (only ₹ figures you were given), no guarantees. Attempt number matters: the 3rd is a graceful last note. End with "(Reply STOP to opt out)".',
        `Lead: ${lead.name}\nAttempt: ${lead.followupCount + 1} of ${MAX_FOLLOWUPS}\nProfile: ${JSON.stringify(lead.profile)}\nObjections: ${lead.objections.map((o) => o.type).join(', ') || 'none'}\nRecent chat:\n${recent}`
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

  return { text, meta };
}

async function runFollowups({
  respectQuietHours = true,
  extraHours = 0,
  dry = false,
  onlyLead = null
} = {}) {
  const t = now() + extraHours * 3600e3;
  const decisions = [];

  const d = (lead, action, reason, extra = {}) =>
    decisions.push({
      leadId: lead.id,
      name: lead.name,
      action,
      reason,
      ...extra
    });

  for (const cb of db.callbacks.filter(
    (c) => c.status === 'pending' && c.when <= t
  )) {
    const lead = db.leads.find((l) => l.id === cb.leadId);

    if (!lead || (onlyLead && lead.id !== onlyLead)) continue;

    if (!dry) {
      cb.status = 'due';
      log('callback_due', lead.id, { cbId: cb.id });
    }

    d(lead, 'human', `Scheduled callback is due (${cb.note || 'counsellor call'})`);
  }

  for (const lead of db.leads.filter(
    (l) => !l.isEval && (!onlyLead || l.id === onlyLead)
  )) {
    if (lead.optedOut || !lead.consent) {
      if (lead.status !== 'opted_out' || onlyLead) {
        d(lead, 'skipped', 'No consent / opted out – never contacted');
      }
      continue;
    }

    if (TERMINAL.includes(lead.status)) {
      if (lead.status === 'escalated') {
        d(lead, 'human', 'Escalated – waiting for human counsellor');
      }
      continue;
    }

    if (!lead.lastContactAt) continue;

    const idleH = (t - lead.lastContactAt) / 3600e3;

    if (lead.followupCount >= MAX_FOLLOWUPS) {
      if (idleH >= WAIT_H[2]) {
        if (!dry) {
          lead.status = 'lost';
          lead.lostReason = `No response after ${MAX_FOLLOWUPS} follow-ups`;
          log('lead_closed', lead.id);
        }

        d(
          lead,
          'stopped',
          `No reply after ${MAX_FOLLOWUPS} follow-ups – closing lead`
        );
      }

      continue;
    }

    const need = WAIT_H[lead.followupCount];

    if (idleH < need) {
      d(
        lead,
        'skipped',
        `Waiting – idle ${idleH.toFixed(0)}h, next follow-up after ${need}h`
      );
      continue;
    }

    if (lead.score >= 70 && lead.followupCount >= 1) {
      if (!dry) {
        lead.status = 'escalated';
        lead.escalatedReason =
          'High-intent lead went quiet – human call recommended';
        log('escalated', lead.id, { reason: lead.escalatedReason });
      }

      d(
        lead,
        'human',
        `High-intent lead (score ${lead.score}) quiet after follow-up – escalating to a human`
      );
      continue;
    }

    const channels = lead.consentChannels || [];
    const ch = channels.includes(lead.channelPref)
      ? lead.channelPref
      : channels[0];

    if (!ch) {
      d(lead, 'skipped', 'No consented channel');
      continue;
    }

    if (respectQuietHours && !dry) {
      const h = istHour(t);

      if (h < 9 || h >= 20) {
        d(
          lead,
          'skipped',
          `Quiet hours (${h}:00 IST) – deferred to 9am–8pm window`
        );
        continue;
      }
    }

    if (dry) {
      d(lead, 'sent', 'would send');
      continue;
    }

    const { text, meta } = await compose(lead);

    lead.followupCount += 1;
    lead.lastContactAt = t;
    lead.signals.followups = (lead.signals.followups || 0) + 1;

    await finish(lead, text, meta, ch);

    d(
      lead,
      'sent',
      `Idle ${idleH.toFixed(0)}h → follow-up #${lead.followupCount} via ${ch} (context: ${prodName(lead) || 'general'}; objections: ${lead.objections.map((o) => o.type).join(',') || 'none'})`,
      { channel: ch, message: text }
    );
  }

  if (!dry) await save();

  return decisions;
}

module.exports = { runFollowups };
