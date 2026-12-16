# EduNova AI Sales Agent

End-to-end AI sales agent for **EduNova**, a (synthetic) Indian online tech-upskilling academy selling five courses (₹19,999–₹54,999).
Stack: **Next.js 14 (JS) + Tailwind** frontend, **Express** backend, Claude (tool use) with a rule-based fallback engine. Light UI.

## Run locally
```bash
# terminal 1
cd backend && cp .env.example .env && npm install && npm start        # http://localhost:4000
# terminal 2
cd frontend && cp .env.example .env.local && npm install && npm run dev # http://localhost:3000
```
`ANTHROPIC_API_KEY` is optional. Without it the agent runs on the rule-based engine (everything works, replies are less fluent). With it, Claude handles conversations using tools.

Demo path: Dashboard → **Load demo customers** → Sales chat (play the customer; use the scenario chips) → Leads → fast-forward 24h → **Run follow-up engine** → Reports → **Generate report now** → Evaluation → **Run evaluation**.

## Deploy (free tier, ~10 minutes)
1. Push this folder to GitHub.
2. **Backend → Render**: New → Blueprint (uses `render.yaml`) or Web Service with root dir `backend`, build `npm install`, start `npm start`. Add env `ANTHROPIC_API_KEY` (optional). Copy the URL, e.g. `https://edunova-api.onrender.com`.
3. **Frontend → Vercel**: import the repo, root directory `frontend`, add env `NEXT_PUBLIC_API_URL=<your Render URL>`. Deploy and send the Vercel link.
4. Optional: set `CORS_ORIGIN` on Render to your Vercel URL. Free Render services sleep when idle (first request takes ~30s) and have an ephemeral disk, so open the app once before the demo and click **Load demo customers**.

## 1. Business understanding
- **Business:** EduNova sells live, mentor-led tech courses (Full-Stack, Data Science, AI/ML, UI/UX, Digital Marketing). Leads arrive from Instagram/Google ads, webinars, website forms and referrals.
- **Segments:** freshers and career switchers (price sensitive, need placement proof), working professionals (time constrained), non-IT graduates (low confidence), students (need parental approval).
- **Existing journey:** lead form → counsellor call (slow, inconsistent follow-up) → demo class → fee discussion → token payment → enrolment.
- **Pain points / objections:** price, "need to think", time, trust in outcomes (no job guarantee), competitor comparison, family approval, discount haggling.
- **Conversion:** token payment confirmed (`converted`). Payment link sent is tracked as a funnel step.
- **Where AI adds value:** instant 24x7 first response, consistent qualification, never forgetting a follow-up, human time spent only on hot/escalated leads, and structured data from every conversation.

## 2. Architecture
```
Next.js dashboard ──HTTP──▶ Express API
                              ├─ classifier.js  intent, sentiment, objections, entities, opt-out (rules, <1ms, free)
                              ├─ agent.js       Claude tool-use loop  ──fails──▶  rule-based engine
                              │     tools: search_knowledge · update_lead_profile · request_discount · send_payment_link · schedule_callback · escalate_to_human
                              ├─ guardrails     price/number verification, 10% discount cap, no-guarantee check, opt-out
                              ├─ analysis.js    status · score · disposition · summary · next action
                              ├─ followups.js   autonomous scheduler (every minute)
                              ├─ reports.js     metrics → insights → narrative → markdown → webhook (daily 6pm IST)
                              ├─ eval.js        scenario harness + playbook feedback loop
                              └─ db.js          JSON file store (swap for Postgres in production)
```
Conversations are not scripted: Claude decides what to ask, pitch and do. Server-side code enforces the rules that must never depend on a model (opt-out, discount cap, price accuracy, escalation).

## 3. Model selection
| Need | Choice | Alternatives considered | Trade-off |
|---|---|---|---|
| Conversation + tool use | **Claude Haiku-class** (`ANTHROPIC_MODEL`, default `claude-haiku-5-5`) | Larger Claude (better nuance, 3–5x cost/latency), GPT-4o-mini / Gemini Flash (comparable), open-source Llama (cheap but weaker tool use) | Sales chat needs low latency (~1–2 s) and low cost; a small model with retrieval + guardrails is accurate enough. Swap model via one env var. |
| Intent / sentiment / objections | **Rule-based classifier** | Fine-tuned classifier, LLM classification | Free, instant and deterministic; essential for compliance (opt-out). Lower recall on unusual phrasing; the LLM still sees the full message. |
| Retrieval | **Keyword scoring over a small KB** (tool call) | Vector embeddings + pgvector | Catalog is tiny (12 docs), so keyword search is exact and has zero cost. Move to embeddings when the KB grows. |
| Lead scoring | **Transparent heuristic score** (profile completeness + signals) | ML conversion model | No training data yet; explainable. Replace with a model once ~1k outcomes exist. |
| Voice (not built) | Whisper / Deepgram STT + ElevenLabs TTS | – | Channel is text/WhatsApp-style; voice adds latency and cost. The agent core is channel-agnostic. |
| Fallback | **Rule-based engine** | Second LLM provider | Works offline, zero cost, accurate on prices; cannot hold a free-form conversation. |

Benchmark results: run **Evaluation** in the app (it reports score, latency, cost and failures per run).

## 4. Autonomous follow-ups
The engine decides per lead: **who** (active, consented, non-terminal leads), **when** (idle 24h → 48h → 96h), **channel** (preferred and consented), **context** (product, objections, recent chat), **when to stop** (3 attempts with no reply → closed as lost), **when to involve a human** (high-intent lead goes quiet, escalation, due callbacks). It skips quiet hours (9am–8pm IST), never contacts opted-out leads, and logs a reason for every decision.

## 5. Reporting
Dashboard + automatically generated daily management report (stored, downloadable as Markdown, optionally POSTed to `REPORT_WEBHOOK_URL`): lead summaries and dispositions, funnel, product demand, objections, lost reasons, follow-up recommendations, AI latency/cost/fallback/hallucination metrics, and **insights with recommended actions** (top objection, biggest funnel drop-off, warm leads going cold, manager approvals needed, fallback rate, etc.). Sample: Reports page → Generate.

## 6. Evaluation framework
| Metric | How measured |
|---|---|
| Product knowledge accuracy / hallucination rate | Every reply is scanned for ₹ amounts not in the catalog (allowing policy discounts/EMI), unsupported "guarantee" claims and discounts above 10%. Flagged replies are replaced by a verified answer (guardrail override) and counted. |
| Task completion | Replies with no fallback, no flag and no negative feedback ÷ all replies. |
| Objection handling / qualification | Scenario checks + objection and profile capture per lead. |
| Conversion, cost per interaction / conversion | Dashboard funnel + token-based cost tracking. |
| Failure recovery | "Simulate AI outage" button + automated scenario: agent still replies with correct prices. |
| Customer experience | 👍/👎 on any reply with reviewer correction. |
| **Improves over time** | A 👎 with a correction becomes a playbook rule injected into the prompt immediately; failing eval checks show what to add; score history is tracked. |

Automated scenarios (all seven mandatory cases + price accuracy): undecided, competitor comparison, unauthorised discount, returning customer, contradictory info, API/model failure, opt-out.

## 7. Unit economics (estimates)
Assumptions: ~6 turns/lead, ~1.2k input + 150 output tokens/turn with tool loops, Haiku-class pricing ≈ $1/$5 per million tokens, ₹85/$.
- AI cost ≈ $0.01–0.02 per lead ≈ **₹1–2 per lead**, vs ₹120 assumed for a human counsellor first-pass (`HUMAN_COST_PER_LEAD_INR`).
- At 10,000 leads/month: ≈ ₹10–20k AI cost vs ≈ ₹12 lakh human first-pass cost. Humans are reserved for hot and escalated leads.
- Cost per conversion = total AI cost ÷ conversions (shown live on the dashboard).

## 8. Known limitations and next steps
- JSON-file storage and single-process scheduler: move to Postgres + a job queue (BullMQ) for multi-instance deployments.
- Channels are simulated in the chat UI; production needs WhatsApp Business API / email / voice providers and message-window rules.
- Payment is a simulated gateway webhook; integrate Razorpay/Stripe.
- Rule classifier misses unusual phrasing; add an LLM classification pass or fine-tuned model.
- Retrieval is keyword-based; add embeddings as the KB grows.
- Lead score is heuristic; train a conversion model after collecting outcomes.
- No authentication on the demo dashboard; add auth before real customer data.
- Synthetic data only; no unsolicited real-customer messaging.
#   A I - S a l e s - A g e n t  
 