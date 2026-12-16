
const { db, save, id } = require('./db');
const llm = require('./llm');
const { products } = require('./catalog');
const { qualCount, prodName } = require('./analysis');
const { now, istDate, inr } = require('./util');

const HUMAN_COST_PER_LEAD = Number(process.env.HUMAN_COST_PER_LEAD_INR || 120);
const USD_INR = Number(process.env.USD_INR || 85);

const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);

function compute() {
  const leads = db.leads.filter((l) => !l.isEval);
  const ids = new Set(leads.map((l) => l.id));
  const msgs = db.messages.filter((m) => ids.has(m.leadId));
  const T = now();

  const replied = new Set(msgs.filter((m) => m.role === 'user').map((m) => m.leadId));

  const funnel = [
    ['Leads ingested', leads.length],
    ['Engaged (replied)', leads.filter((l) => replied.has(l.id)).length],
    ['Qualified (3+ facts)', leads.filter((l) => qualCount(l) >= 3).length],
    ['Interested (pricing / buy intent)', leads.filter((l) => l.signals.pricing || l.signals.ready || ['interested', 'undecided', 'payment_pending', 'converted'].includes(l.status)).length],
    ['Payment link sent', leads.filter((l) => l.signals.paymentLinkSent).length],
    ['Converted', leads.filter((l) => l.status === 'converted').length],
  ].map(([stage, count], i, a) => ({
    stage,
    count,
    pctOfTotal: pct(count, a[0][1]),
    pctOfPrev: i ? pct(count, a[i - 1][1]) : 100
  }));

  const count = (s) => leads.filter((l) => l.status === s).length;

  const productDemand = products.map((p) => {
    const ls = leads.filter((l) => l.profile.product_interest === p.id);
    const conv = ls.filter((l) => l.status === 'converted');

    return {
      id: p.id,
      product: p.name,
      leads: ls.length,
      paymentLinks: ls.filter((l) => l.signals.paymentLinkSent).length,
      converted: conv.length,
      revenue: conv.reduce((a, l) => a + (l.amount || 0), 0)
    };
  });

  const objMap = {};

  leads.forEach((l) => {
    l.objections.forEach((o) => {
      objMap[o.type] = (objMap[o.type] || 0) + 1;
    });
  });

  const objections = Object.entries(objMap)
    .map(([type, leadsCount]) => ({ type, leads: leadsCount }))
    .sort((a, b) => b.leads - a.leads);

  const lostMap = {};

  leads.filter((l) => ['lost', 'opted_out'].includes(l.status)).forEach((l) => {
    const r = l.status === 'opted_out'
      ? 'Opted out (do not contact)'
      : l.lostReason || 'Unknown';

    lostMap[r] = (lostMap[r] || 0) + 1;
  });

  const lostReasons = Object.entries(lostMap)
    .map(([reason, n]) => ({ reason, leads: n }))
    .sort((a, b) => b.leads - a.leads);

  const ai = msgs.filter((m) => m.role === 'agent' && m.meta && m.meta.mode);
  const llmMsgs = ai.filter((m) => m.meta.mode === 'claude');
  const lat = ai.map((m) => m.meta.latencyMs || 0).sort((a, b) => a - b);

  const totalCost = ai.reduce((a, m) => a + (m.meta.cost || 0), 0);
  const flagged = ai.filter((m) => (m.meta.flags || []).length).length;

  const fb = msgs.filter((m) => m.meta && m.meta.feedback);
  const down = fb.filter((m) => m.meta.feedback.rating === 'down').length;
  const failed = ai.filter((m) => m.meta.fallback).length;

  const completion = ai.length
    ? pct(ai.filter((m) => !m.meta.fallback && !(m.meta.flags || []).length && !(m.meta.feedback && m.meta.feedback.rating === 'down')).length, ai.length)
    : 100;

  const converted = count('converted');
  const revenue = leads
    .filter((l) => l.status === 'converted')
    .reduce((a, l) => a + (l.amount || 0), 0);

  const p95Index = lat.length
    ? Math.min(lat.length - 1, Math.ceil(lat.length * 0.95) - 1)
    : 0;

  const aiPerf = {
    interactions: ai.length,
    llmInteractions: llmMsgs.length,
    avgLatencyMs: ai.length
      ? Math.round(lat.reduce((a, b) => a + b, 0) / ai.length)
      : 0,
    p95LatencyMs: lat.length ? lat[p95Index] : 0,
    tokensIn: ai.reduce((a, m) => a + (m.meta.tokensIn || 0), 0),
    tokensOut: ai.reduce((a, m) => a + (m.meta.tokensOut || 0), 0),
    totalCostUsd: totalCost,
    costPerInteractionUsd: ai.length ? totalCost / ai.length : 0,
    fallbackRate: pct(failed, ai.length),
    hallucinationFlagRate: pct(flagged, ai.length),
    guardrailOverrides: ai.filter((m) => m.meta.guardrail).length,
    taskCompletionRate: completion,
    escalationRate: pct(count('escalated'), leads.filter((l) => replied.has(l.id)).length),
    thumbsUp: fb.length - down,
    thumbsDown: down,
    toolCalls: ai.reduce((a, m) => a + (m.meta.tools || []).length, 0),
    mode: llm.enabled()
      ? `Claude (${llm.MODEL}) + rules fallback`
      : 'Rule-based engine (no API key)'
  };

  const costPerLeadInr = leads.length
    ? (totalCost * USD_INR) / leads.length
    : 0;

  const unitEconomics = {
    costPerLeadInr,
    costPerConversionInr: converted
      ? (totalCost * USD_INR) / converted
      : null,
    humanCostPerLeadInr: HUMAN_COST_PER_LEAD,
    savingVsHumanPct: HUMAN_COST_PER_LEAD
      ? Math.round((1 - costPerLeadInr / HUMAN_COST_PER_LEAD) * 100)
      : 0,
    revenue,
    avgOrderValue: converted ? revenue / converted : 0
  };

  const leadRows = leads.map((l) => ({
    id: l.id,
    name: l.name,
    status: l.status,
    disposition: l.disposition,
    score: l.score,
    product: prodName(l) || '-',
    intent: l.intent,
    objections: l.objections.map((o) => o.type),
    summary: l.summary,
    nextAction: l.nextAction,
    lostReason: l.lostReason || null,
    idleHours: l.lastContactAt
      ? Math.round((T - l.lastContactAt) / 3600e3)
      : null
  })).sort((a, b) => b.score - a.score);

  const r = {
    generatedAt: T,
    date: istDate(T),
    totals: {
      leads: leads.length,
      converted,
      lost: count('lost'),
      optedOut: count('opted_out'),
      escalated: count('escalated'),
      paymentPending: count('payment_pending'),
      undecided: count('undecided'),
      interested: count('interested'),
      conversionRate: pct(converted, leads.length),
      revenue
    },
    last24h: {
      newLeads: leads.filter((l) => T - l.createdAt < 864e5).length,
      messages: msgs.filter((m) => T - m.ts < 864e5).length
    },
    funnel,
    productDemand,
    objections,
    lostReasons,
    aiPerf,
    unitEconomics,
    leads: leadRows,
    pendingCallbacks: db.callbacks.filter((c) => c.status === 'pending').length
  };

  r.insights = insights(r);

  return r;
}

function insights(r) {
  const out = [];
  const add = (severity, title, detail, action) => {
    out.push({ severity, title, detail, action });
  };

  const T = r.totals;

  if (!T.leads) {
    return [{
      severity: 'info',
      title: 'No data yet',
      detail: 'No leads have been ingested.',
      action: 'Seed demo leads or ingest leads via POST /api/leads.'
    }];
  }

  const top = r.objections[0];

  if (top) {
    add(
      'warn',
      `"${top.type.replace(/_/g, ' ')}" is the top objection`,
      `${top.leads} of ${r.funnel[1].count || 0} engaged leads raised it.`,
      top.type === 'price'
        ? 'Lead with no-cost EMI (₹/month framing) and the 10% early-bird earlier in the pitch.'
        : top.type === 'need_to_think'
          ? 'Push the free demo class (Wed/Sat) as the default next step instead of open-ended follow-ups.'
          : top.type === 'competitor'
            ? 'Add a sharper, fair comparison to the playbook (live classes, mentor, capped batch).'
            : 'Add a targeted rebuttal to the playbook.'
    );
  }

  let worst = null;

  r.funnel.slice(1).forEach((f, i) => {
    if (f.pctOfPrev < (worst?.pctOfPrev ?? 101) && r.funnel[i].count >= 2) {
      worst = f;
    }
  });

  if (worst) {
    add(
      'warn',
      `Biggest funnel drop-off: ${worst.stage}`,
      `Only ${worst.pctOfPrev}% of the previous stage reaches "${worst.stage}".`,
      'Review conversations at this stage and tune the pitch / call-to-action.'
    );
  }

  const hot = r.leads.filter((l) =>
    ['interested', 'undecided'].includes(l.status) &&
    l.score >= 60 &&
    (l.idleHours ?? 0) >= 24
  );

  if (hot.length) {
    add(
      'high',
      `${hot.length} warm lead(s) idle for 24h+`,
      hot.map((l) => `${l.name} (score ${l.score})`).join(', '),
      'Run the follow-up engine or have a counsellor call them today.'
    );
  }

  if (T.escalated || r.leads.some((l) => /manager/i.test(l.nextAction))) {
    add(
      'high',
      'Human attention required',
      `${T.escalated} escalated lead(s); ${r.leads.filter((l) => /manager/i.test(l.nextAction)).length} discount request(s) above policy awaiting a manager.`,
      'Assign a counsellor/manager and resolve within 2 working hours.'
    );
  }

  if (T.paymentPending) {
    add(
      'info',
      `${T.paymentPending} payment(s) pending`,
      'Payment link sent but not completed.',
      'Send a nudge reminding that ₹2,000 token blocks the seat and refunds are available for 7 days.'
    );
  }

  const a = r.aiPerf;

  if (a.fallbackRate > 5) {
    add(
      'high',
      `LLM fallback rate is ${a.fallbackRate}%`,
      'Replies are being served by the degraded rule-based engine.',
      'Check API key, quota and provider status; consider a secondary model.'
    );
  }

  if (a.hallucinationFlagRate > 0) {
    add(
      'warn',
      `${a.hallucinationFlagRate}% of replies tripped a hallucination guardrail`,
      `${a.guardrailOverrides} replies were auto-corrected before sending.`,
      'Review flagged replies and add corrections to the playbook.'
    );
  }

  if (a.thumbsDown) {
    add(
      'warn',
      `${a.thumbsDown} reply(ies) rated poorly by reviewers`,
      'Reviewer corrections are injected into the agent playbook automatically.',
      'Review the playbook for conflicting guidance.'
    );
  }

  const lr = r.lostReasons[0];

  if (lr) {
    add(
      'info',
      `Top reason for lost leads: ${lr.reason}`,
      `${lr.leads} lead(s).`,
      /competitor/i.test(lr.reason)
        ? 'Engage earlier with the comparison + demo class before the lead decides elsewhere.'
        : /opted/i.test(lr.reason)
          ? 'Review outreach frequency and first-message tone.'
          : 'Revisit qualification to filter low-fit leads earlier.'
    );
  }

  const dm = r.productDemand
    .filter((p) => p.leads >= 2 && !p.converted)
    .sort((x, y) => y.leads - x.leads)[0];

  if (dm) {
    add(
      'info',
      `${dm.product}: ${dm.leads} interested, 0 converted`,
      'High demand but no conversion yet.',
      'Review pricing objections and consider a targeted offer or webinar for this course.'
    );
  }

  if (r.unitEconomics.savingVsHumanPct > 0) {
    add(
      'good',
      `AI cost per lead ≈ ${inr(r.unitEconomics.costPerLeadInr)} vs ${inr(r.unitEconomics.humanCostPerLeadInr)} human`,
      `~${r.unitEconomics.savingVsHumanPct}% cheaper per lead handled.`,
      'Keep humans for escalations and high-intent closing calls.'
    );
  }

  return out;
}

async function narrative(r) {
  const base =
    `${r.totals.leads} leads, ${r.totals.converted} converted (${r.totals.conversionRate}%), ${r.totals.undecided + r.totals.interested} still warm, ${r.totals.lost + r.totals.optedOut} lost/opted-out. ` +
    r.insights.slice(0, 3).map((i) => i.title + '.').join(' ');

  if (!llm.enabled() || db.settings.failureMode) {
    return base;
  }

  try {
    const x = await llm.text(
      'You are a sales analyst. Write a 4-sentence executive summary for a sales manager from this JSON: what happened, the biggest problem, and the top 2 actions. Plain text, no markdown.',
      JSON.stringify({
        totals: r.totals,
        funnel: r.funnel,
        objections: r.objections,
        lost: r.lostReasons,
        insights: r.insights
      }),
      300
    );

    return x.text || base;
  } catch {
    return base;
  }
}

function toMarkdown(r) {
  const t = r.totals;
  const a = r.aiPerf;
  const u = r.unitEconomics;

  const tbl = (h, rows) =>
    `| ${h.join(' | ')} |\n|${h.map(() => '---').join('|')}|\n${rows.map((x) => `| ${x.join(' | ')} |`).join('\n')}`;

  return `# EduNova AI Sales Agent – Daily Management Report (${r.date})

## Executive summary
${r.narrative}

## Headline numbers
${tbl(['Leads', 'Converted', 'Conversion', 'Revenue', 'Warm leads', 'Lost / opted out', 'Escalated'], [[t.leads, t.converted, t.conversionRate + '%', inr(t.revenue), t.undecided + t.interested + t.paymentPending, t.lost + t.optedOut, t.escalated]])}

## Insights and recommended actions
${r.insights.map((i) => `- **[${i.severity.toUpperCase()}] ${i.title}** — ${i.detail} _Action: ${i.action}_`).join('\n')}

## Sales funnel
${tbl(['Stage', 'Leads', '% of total', '% of previous'], r.funnel.map((f) => [f.stage, f.count, f.pctOfTotal + '%', f.pctOfPrev + '%']))}

## Product demand
${tbl(['Product', 'Leads', 'Payment links', 'Converted', 'Revenue'], r.productDemand.map((p) => [p.product, p.leads, p.paymentLinks, p.converted, inr(p.revenue)]))}

## Objections and lost sales
${r.objections.map((o) => `- ${o.type.replace(/_/g, ' ')}: ${o.leads} lead(s)`).join('\n') || '- none'}

Lost / non-conversion reasons:
${r.lostReasons.map((o) => `- ${o.reason}: ${o.leads}`).join('\n') || '- none'}

## Lead dispositions and next actions
${tbl(['Lead', 'Disposition', 'Score', 'Product', 'Next action'], r.leads.map((l) => [l.name, l.disposition, l.score, l.product, l.nextAction]))}

## AI performance and cost
${tbl(['Interactions', 'Avg latency', 'p95 latency', 'Fallback rate', 'Hallucination flags', 'Task completion', 'Cost / interaction', 'Total cost'], [[a.interactions, a.avgLatencyMs + ' ms', a.p95LatencyMs + ' ms', a.fallbackRate + '%', a.hallucinationFlagRate + '%', a.taskCompletionRate + '%', '$' + a.costPerInteractionUsd.toFixed(5), '$' + a.totalCostUsd.toFixed(4)]])}

Unit economics: cost per lead ${inr(u.costPerLeadInr)}, cost per conversion ${u.costPerConversionInr == null ? 'n/a' : inr(u.costPerConversionInr)}, human baseline ${inr(u.humanCostPerLeadInr)} per lead. Mode: ${a.mode}.
`;
}

async function generate({ deliver = true } = {}) {
  const r = compute();

  r.narrative = await narrative(r);
  r.markdown = toMarkdown(r);
  r.id = id();
  r.delivery = { webhook: false };

  if (deliver && process.env.REPORT_WEBHOOK_URL) {
    try {
      const x = await fetch(process.env.REPORT_WEBHOOK_URL, {
  signal: AbortSignal.timeout(10000),
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          text: r.markdown.slice(0, 3500),
          content: r.markdown.slice(0, 1900)
        })
      });

      r.delivery = {
        webhook: x.ok,
        status: x.status
      };
    } catch (e) {
      r.delivery = {
        webhook: false,
        error: e.message
      };
    }
  }

  db.reports.push(r);

  if (db.reports.length > 30) {
    db.reports.shift();
  }

  await save();

  return r;
}

module.exports = { compute, generate, toMarkdown };
