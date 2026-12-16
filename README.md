# EduNova – AI Sales Agent

An AI-powered sales automation platform for EdTech businesses that automates lead qualification, customer conversations, objection handling, follow-ups, and sales reporting.

**Live Demo:** [Frontend Application](https://frontend-indol-one-80.vercel.app/)

**Backend API:** [Render Deployment](https://ai-sales-agent-yphl.onrender.com)

## Key Features

- **AI Sales Conversations:** Understands customer intent, handles objections, and recommends relevant courses.
- **Lead Management:** Tracks customer interests, lead scores, status, and conversation history.
- **Automated Follow-ups:** Identifies inactive leads and executes context-aware follow-up workflows.
- **Business Guardrails:** Enforces pricing accuracy, a maximum 10% discount policy, opt-out handling, and human escalation.
- **Sales Analytics:** Generates reports, conversion insights, and actionable recommendations.
- **Automated Evaluation:** Tests the agent against eight predefined scenarios to measure reliability and correctness.
- **Rule-based Fallback:** Maintains essential sales functionality when the AI provider is unavailable.

## Tech Stack

| Layer | Technologies |
|---|---|
| Frontend | Next.js 14, JavaScript, Tailwind CSS |
| Backend | Node.js, Express.js |
| Database | PostgreSQL, Supabase |
| AI | Claude API, Tool Use |
| Fallback | Rule-based engine |
| Deployment | Vercel, Render |

## Architecture

```text
Next.js Dashboard (Vercel)
          |
       REST API
          |
   Express Backend (Render)
          |
    +-----+------+
    |            |
 AI Sales Agent  Lead Management
    |            |
 Claude API      Follow-ups
    |            |
 Rule Fallback   Analytics
    |            |
    +------+-----+
           |
    PostgreSQL
     (Supabase)
```

## Getting Started

**1. Clone the repository**

```bash
git clone https://github.com/Chandrashekhar44/edunova-ai-sales-agent.git
cd edunova-ai-sales-agent
```

**2. Start the backend**

```bash
cd backend
npm install
```

Configure `.env` with your database connection and optional Anthropic API key.

```bash
npm start
```

**3. Start the frontend**

```bash
cd frontend
npm install
```

Create `.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:4000
```

```bash
npm run dev
```

Frontend: `http://localhost:3000`

Backend: `http://localhost:4000`

## Demo Workflow

1. Open the Dashboard and load demo customers.
2. Select a lead in Sales Chat and interact with the AI agent.
3. Explore lead profiles and objection handling.
4. Trigger the follow-up engine.
5. Generate sales reports.
6. Run automated evaluations and inspect agent performance.

## Evaluation

The evaluation framework covers eight scenarios, including undecided customers, competitor comparisons, discount requests, returning customers, contradictory information, AI failures, opt-outs, and pricing accuracy.

It tracks evaluation scores, passed checks, response latency, estimated AI cost, and fallback usage.

## Future Improvements

- Authentication and role-based access control.
- WhatsApp and email integrations.
- Real payment gateway integration.
- Durable background job processing.
- Improved retrieval and conversion prediction.

## Author

**Chandra Shekhar Banothu**

GitHub: [Chandrashekhar44](https://github.com/Chandrashekhar44)

---

*EduNova – Automating conversations, empowering sales teams, and improving lead conversion.*
