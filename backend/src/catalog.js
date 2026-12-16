
const products = [
  { id: 'fsd', name: 'Full-Stack Web Development', price: 39999, duration: '6 months', level: 'Beginner to intermediate', audience: 'freshers, career switchers and non-IT graduates who want a developer job', skills: 'HTML CSS JavaScript React Node.js Express MongoDB SQL git deployment', highlights: 'live weekend classes, 5 real projects, 1:1 mentor and placement support with 40+ hiring partners' },
  { id: 'ds', name: 'Data Science & Analytics', price: 44999, duration: '7 months', level: 'Beginner to intermediate', audience: 'graduates and working professionals moving into data roles', skills: 'Python SQL statistics pandas machine learning Tableau Power BI', highlights: 'live classes, 6 industry datasets, capstone with mentor review and interview preparation' },
  { id: 'aiml', name: 'AI & Machine Learning Engineering', price: 54999, duration: '8 months', level: 'Intermediate (basic Python helps)', audience: 'developers and analysts who want to build AI products', skills: 'Python deep learning NLP LLMs RAG MLOps deployment', highlights: 'build and deploy LLM/RAG apps, 1:1 mentor, portfolio of 4 AI projects and placement support' },
  { id: 'uiux', name: 'UI/UX Design', price: 29999, duration: '5 months', level: 'Beginner', audience: 'designers, graphic artists and non-tech graduates', skills: 'Figma user research wireframing prototyping design systems portfolio', highlights: 'live studio-style classes, 4 portfolio case studies and portfolio reviews by working designers' },
  { id: 'dm', name: 'Digital Marketing', price: 19999, duration: '4 months', level: 'Beginner', audience: 'students, small business owners and marketers', skills: 'SEO Google Ads Meta Ads analytics content email marketing', highlights: 'live campaigns with real ad budgets, Google and Meta certification prep and freelancing guidance' },
];

const kb = [
  { id: 'discount', title: 'Discount policy', text: 'Counsellors may offer up to 10% early-bird discount on any course if the learner enrols within 7 days. Anything above 10% needs manager approval and must never be promised by the AI agent.' },
  { id: 'emi', title: 'EMI and payment', text: 'No-cost EMI for 3, 6 or 9 months on major cards and partner NBFCs. A refundable token of ₹2,000 blocks a seat.' },
  { id: 'refund', title: 'Refund policy', text: '7-day no-questions-asked refund after the first class. No refunds after that.' },
  { id: 'batches', title: 'Batches and schedule', text: 'New batches start on the first Saturday of every month. Classes are Saturday and Sunday 10am-1pm IST. Recordings stay available for 12 months. Batch size is capped at 30.' },
  { id: 'placement', title: 'Placement support', text: 'Placement support includes resume reviews, mock interviews and referrals to 40+ hiring partners. EduNova does NOT offer a job guarantee.' },
  { id: 'compare', title: 'Comparison with other options', text: 'Compared with self-paced video marketplaces (e.g. Udemy, Coursera): EduNova adds live classes, mentor doubt-clearing, project reviews and placement support, while marketplaces are cheaper and fully flexible. Compared with large bootcamps: EduNova batches are capped at 30 and fees are lower. Never make claims about specific competitors beyond this.' },
  { id: 'demo', title: 'Free demo class and callbacks', text: 'A free 30-minute demo class runs every Wednesday and Saturday at 7pm IST. Counsellor callbacks are available 9am-8pm IST.' },
];

const STOP = new Set('the a an is are of to for and or in on with i me my you your it this that what how do does can will be about tell please want'.split(' '));

const tok = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9₹ ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w));

const docs = [
  ...products.map((p) => ({
    type: 'product',
    id: p.id,
    title: p.name,
    text: `${p.name}. Price ₹${p.price.toLocaleString('en-IN')}. Duration ${p.duration}. Level ${p.level}. For ${p.audience}. Skills: ${p.skills}. ${p.highlights}.`
  })),
  ...kb.map((k) => ({ type: 'policy', ...k }))
];

function search(query, k = 3) {
  const q = tok(query);

  if (!q.length || !Number.isInteger(k) || k <= 0) return [];

  return docs
    .map((d) => {
      const titleTokens = tok(d.title);
      const textTokens = tok(d.title + ' ' + d.text);

      const score = q.reduce(
        (total, word) =>
          total + (textTokens.includes(word) ? 1 + (titleTokens.includes(word) ? 1 : 0) : 0),
        0
      );

      return { document: d, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((item) => item.document);
}

const kbDoc = (id) => kb.find((item) => item.id === id);

module.exports = { products, kb, search, kbDoc };
