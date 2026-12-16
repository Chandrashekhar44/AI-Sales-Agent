
const { db } = require('./db');
const { products } = require('./catalog');

const TERMINAL = ['converted', 'opted_out', 'escalated', 'lost', 'payment_pending'];

const qualCount = (l) =>
  ['goal', 'experience', 'budget', 'timeline'].filter((k) => l.profile[k]).length;

const prodName = (l) =>
  products.find((p) => p.id === l.profile.product_interest)?.name;

function refreshLead(l) {
  const s = l.signals;
  const hasInbound = !!l.lastInboundAt;
  const obj = (l.objections || []).map((o) => o.type);

  let score =
    10 +
    qualCount(l) * 10 +
    (l.profile.product_interest ? 15 : 0) +
    (s.pricing ? 10 : 0) +
    (s.ready ? 20 : 0) -
    (s.negatives || 0) * 15 -
    (obj.includes('trust_outcomes') ? 5 : 0);

  l.score = Math.max(0, Math.min(100, score));

  if (!TERMINAL.includes(l.status)) {
    const blockers = obj.some((o) =>
      ['need_to_think', 'price', 'needs_approval', 'time'].includes(o)
    );

    if (l.profile.product_interest && blockers && l.intent !== 'ready_to_buy') {
      l.status = 'undecided';
    } else if (l.profile.product_interest && (s.pricing || s.ready || l.score >= 50)) {
      l.status = 'interested';
    } else if (qualCount(l) >= 3) {
      l.status = 'qualified';
    } else if (hasInbound) {
      l.status = 'engaged';
    } else {
      l.status = 'new';
    }
  }

  const pendingCb = (db.callbacks || []).some(
    (c) => c.leadId === l.id && c.status === 'pending'
  );

  const map = {
    converted: 'Converted – Enrolled',
    opted_out: 'Do Not Contact',
    escalated: 'Escalated – Human Required',
    lost: `Lost – ${l.lostReason || 'Not interested'}`,
    payment_pending: 'Payment Link Sent – Awaiting Payment',
    undecided: 'Interested – Undecided (Nurture)',
    interested: l.score >= 70 ? 'Hot – Ready to Convert' : 'Interested – Follow Up',
    qualified: 'Qualified – Pitch Pending',
    engaged: 'Engaged – Qualifying',
    new: 'New – Not Contacted'
  };

  l.disposition =
    pendingCb && !TERMINAL.includes(l.status)
      ? 'Callback Scheduled'
      : map[l.status];

  const bits = [`${l.name}`];

  if (l.profile.goal) bits.push(`wants to ${l.profile.goal}`);
  if (prodName(l)) bits.push(`interested in ${prodName(l)}`);
  if (l.profile.experience) bits.push(`experience: ${l.profile.experience}`);
  if (l.profile.budget) bits.push(`budget ₹${l.profile.budget.toLocaleString('en-IN')}`);
  if (l.profile.timeline) bits.push(`timeline: ${l.profile.timeline}`);
  if (obj.length) bits.push(`objections: ${obj.join(', ')}`);
  if (l.discountApproved) bits.push(`${l.discountApproved}% discount approved`);
  if (l.flags.needsManagerApproval) bits.push('asked for discount above policy (manager review)');

  l.summary = bits.join('; ') + `. Status: ${l.status}.`;
  l.nextAction = recommendNext(l);

  return l;
}

function recommendNext(l) {
  const obj = (l.objections || []).map((o) => o.type);

  if (l.status === 'converted') return 'Send onboarding kit and batch details';
  if (l.status === 'payment_pending') return 'Nudge to complete payment (₹2,000 token blocks the seat)';
  if (l.status === 'escalated') return 'Human counsellor to call within 2 working hours';
  if (l.status === 'opted_out') return 'None – do not contact';
  if (l.status === 'lost') return 'Close; revisit only with fresh consent';
  if (l.flags.needsManagerApproval) return 'Manager to review discount request';
  if (obj.includes('price')) return 'Share no-cost EMI and the 10% early-bird offer';
  if (obj.includes('needs_approval')) return 'Invite parent/spouse to the free demo class';
  if (obj.includes('need_to_think')) return 'Invite to the next free demo class (Wed/Sat 7pm)';
  if (obj.includes('competitor')) return 'Send comparison and offer demo class';
  if (l.score >= 70) return 'Offer callback or payment link today';
  if (l.status === 'qualified') return 'Pitch best-fit course with personalised outcomes';

  return 'Continue qualification (goal, experience, budget, timeline)';
}

module.exports = {
  refreshLead,
  recommendNext,
  qualCount,
  prodName,
  TERMINAL
};
