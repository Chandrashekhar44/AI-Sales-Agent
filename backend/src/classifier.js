
const PRODUCT_PATTERNS = [
  ['aiml', /\b(ai|artificial intelligence|machine learning|ml|deep learning|llms?|gen ?ai|generative)\b/i],
  ['ds', /data (science|scientist|analy\w+)|analytics|power ?bi|tableau/i],
  ['fsd', /full.?stack|web dev\w*|mern|\breact\b|node\.?js|front.?end|back.?end/i],
  ['uiux', /ui.?\/?ux|ux design|ui design|figma|product design/i],
  ['dm', /digital marketing|\bseo\b|social media|performance marketing/i],
];

const num = (s, unit) => {
  let n = parseFloat(String(s).replace(/,/g, ''));
  if (/^k|thousand/i.test(unit || '')) n *= 1000;
  if (/^l/i.test(unit || '')) n *= 100000;
  return n;
};

function extractProfile(t) {
  const p = {};

  const b = t.match(/(?:budget|afford|spend|pay)\D{0,25}?(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|lakhs?|l\b)?/i);

  if (b) {
    const n = num(b[1], b[2]);
    if (n >= 1000) p.budget = n;
  }

  const exp = t.match(/(\d+)\s*\+?\s*(?:years?|yrs?)\b[^.]{0,20}(?:experience|exp|coding|developer|working|industry)/i);

  if (exp || /experienced|senior|working (as|in) (a |an )?(developer|engineer|analyst)/i.test(t)) {
    p.experience = 'experienced' + (exp ? ` (${exp[1]} yrs)` : '');
  } else if (/\b(complete(ly) )?(beginner|fresher|newbie)\b|no (prior |previous )?(experience|coding|programming)|never (coded|programmed)|from scratch|non.?it\b/i.test(t)) {
    p.experience = 'beginner';
  }

  const tl = t.match(/\b(asap|immediately|right away|this (?:week|month)|next (?:week|month)|within (?:\d+|a|one|two|three) (?:weeks?|months?)|in \d+ (?:weeks?|months?))\b/i);

  if (tl) p.timeline = tl[0];

  const g = t.match(/(switch (?:my )?career[^.,;!?]*|get (?:a |my )?(?:first )?(?:job|promotion)[^.,;!?]*|become (?:a |an )?[^.,;!?]{3,30}|crack interviews|upskill[^.,;!?]*|freelanc\w*|start (?:a|my own) business[^.,;!?]*)/i);

  if (g) p.goal = g[1].trim();

  return p;
}

function findContradictions(prev = {}, next = {}) {
  const out = [];

  if (prev.experience && next.experience) {
    const a = prev.experience.startsWith('beginner');
    const b = next.experience.startsWith('beginner');

    if (a !== b) {
      out.push(`earlier you said "${prev.experience}", now "${next.experience}".`);
    }
  }

  if (prev.budget && next.budget && Math.max(prev.budget, next.budget) / Math.min(prev.budget, next.budget) >= 2) {
    out.push(`earlier your budget was ₹${prev.budget.toLocaleString('en-IN')}, now ₹${next.budget.toLocaleString('en-IN')}.`);
  }

  return out;
}

function classify(text) {
  const t = text.toLowerCase();

  const optOut = /^\s*(stop|unsubscribe)\s*[.!]*\s*$/.test(t) ||
    /\b(stop messaging|stop calling|stop texting|stop emailing|stop contacting|stop sending|stop whatsapp|unsubscribe|do not contact|don't contact|do not call|don't call|do not message|don't message|do not text|don't text|do not email|don't email|no more (messages|calls|emails|communication|contact)|remove me|remove my number|leave me alone|opt.?out|please stop|don't send me anything|do not send me anything)\b/.test(t);

  const pm = text.match(/(\d{1,3})\s*(%|percent|per cent)/i);

  const discountWords = /\b(discount|coupon|cheaper|reduce (the )?price|lower (the )?price|concession|half price|waive|off|special offer)\b/i.test(t);

  const discountPercent = pm && discountWords
    ? Number(pm[1])
    : /half price/i.test(t)
      ? 50
      : /free of cost|for free/i.test(t) && discountWords
        ? 100
        : null;

  const products = PRODUCT_PATTERNS
    .filter(([, r]) => r.test(text))
    .map(([id]) => id);

  const objections = [];

  if (/expensive|costly|too much|can't afford|cannot afford|high (price|fee)|out of (my )?budget/i.test(t)) objections.push('price');
  if (/no time|too busy|work(ing)? full|not enough time|schedule (is|clash)/i.test(t)) objections.push('time');
  if (/job guarantee|placement guarantee|genuine|legit|worth it|reviews|proof|trust/i.test(t)) objections.push('trust_outcomes');
  if (/udemy|coursera|scaler|upgrad|great ?learning|simplilearn|unacademy|physics ?wallah|coding ninjas|youtube|other (course|platform|institute)|competitor|elsewhere/i.test(t)) objections.push('competitor');
  if (/think about|think it over|not sure|let me see|undecided|maybe later|decide later|will decide|confused/i.test(t)) objections.push('need_to_think');
  if (/parents?|wife|husband|family|spouse/i.test(t)) objections.push('needs_approval');
  if (discountPercent !== null) objections.push('price');

  const complaint = /scam|fraud|cheat|worst|terrible|useless|furious|legal|consumer court|harass|complain/i.test(t);
  const humanRequest = /\b(human|manager|real person|supervisor|senior counsel)\b/i.test(t);

  const notInterested = /not interested|no thanks|no thank you|don't need|do not need|already (joined|enrolled|bought|taken)|joined (another|elsewhere|other)|found (another|something else)/i.test(t);

  const ready = /(i('| a)?m|i will|let's|ready to) (join|enrol|enroll|buy|pay|sign up|go ahead)|how (do|can) i (pay|enrol|enroll|join)|send (me )?(the )?(payment )?link|book (my )?seat|take it|i('| wi)ll take/i.test(t);

  const callback = /call me|callback|call back|schedule (a )?call|talk to (someone|a counsel)|speak to|give me a call/i.test(t);

  const pricing = /price|fees?\b|cost|how much|emi|instal+ment|₹|\brs\.?\b/i.test(t);

  const competitor = objections.includes('competitor') || /compare|better than|difference between/i.test(t);

  let intent = 'other';

  if (optOut) intent = 'opt_out';
  else if (complaint) intent = 'complaint';
  else if (humanRequest) intent = 'human_request';
  else if (notInterested) intent = 'not_interested';
  else if (ready) intent = 'ready_to_buy';
  else if (discountPercent !== null || (discountWords && !competitor)) intent = 'discount_request';
  else if (competitor) intent = 'competitor_comparison';
  else if (callback) intent = 'callback_request';
  else if (pricing) intent = 'pricing';
  else if (objections.includes('need_to_think')) intent = 'undecided';
  else if (products.length) intent = 'product_inquiry';
  else if (/^\s*(hi|hello|hey|hii+|namaste|good (morning|evening|afternoon))\b/i.test(t)) intent = 'greeting';

  const neg = /not happy|angry|annoy|waste|scam|worst|hate|frustrat|terrible|useless|irritat|fraud/i.test(t);
  const pos = /great|love|awesome|excited|interested|thanks|thank you|sounds good|perfect|amazing|nice/i.test(t);

  return {
    intent,
    sentiment: neg ? 'negative' : pos ? 'positive' : 'neutral',
    optOut,
    objections: [...new Set(objections)],
    discountPercent,
    products,
    profile: extractProfile(text),
    ready,
    pricing
  };
}

module.exports = { classify, findContradictions };
