# GatorAdvisor AI
**An AI-Assisted Academic Planner for UF Students**
Built by the GatorAdvisor GatorAI Project Team

---

## Goal
Create an AI-assisted academic planner for UF students.

GatorAdvisor AI computes a real degree audit and ranked schedule recommendations with deterministic engines. It then uses AI only to explain those results conversationally.

---

## Problem It Solves
- UF students have to manually reconcile degree requirements, prerequisites, Gen Ed, Critical Tracking deadlines, and course scheduling across multiple semesters.
- Registration can be hard to navigate with all the requirements a major has, especially for freshmen. GatorAdvisor gives students a clearer idea of what is expected.
- Students also have no easy way to find courses that match their interests or to know which professors fit how they learn.

---

## Main Features

### Core Planning
Degree audit, multi-semester pipeline, and What-If simulation.

### Transcript Import
Upload a UF transcript to automatically load the courses a student has already completed. The student confirms the parsed courses before they are saved. Only course codes, grades, and credits are stored; the PDF is discarded after parsing.

### Schedule Builder
Build, save, and compare weekly schedules for each term, with conflict detection.

### Registration Planner
Assemble and validate schedules before registration.

### Discovery
Course explorer, prerequisites, a visual dependency graph, and the recommendation engine.

### ML Course Recommendations
Recommends classes based on each student's interests, collected from an interest survey, and on professor ratings. It only suggests courses the student is eligible to take.

### Professor Pages
GatorAdvisor's own multi-axis ratings and student reviews.

### Official Integration
Direct links out to official UF and RateMyProfessors (RMP) pages. Each instructor also shows RMP summary numbers (quality, difficulty, would-take-again, rating count), collected weekly by `tools/rmp/` from RMP's private API and always credited and linked to RMP. No review text is stored. `NEXT_PUBLIC_SHOW_RMP=false` hides it all. RMP's terms and robots.txt don't allow this; the team accepted that risk on 2026-11-18, and the feature can be switched off at any time.

### AI Advisor
A grounded conversational assistant designed to explain complex academic paths clearly.

### Real-Time Tech
Live tool calling, conversational streaming, and persistent dialogue history.

### Safety & Reliability
Deterministic grounding verification with a safe conversational fallback mode.

---

## Key Technology Used
- **Deterministic rules engine** for degree audits (prerequisites, GPA, Gen Ed, Critical Tracking)
- **Backtracking search** for schedule generation, plus **multi-factor ranking** for recommendations
- **ML recommendation model** that matches interest-survey results to course content and blends in professor ratings
- **Transcript parser** that extracts completed courses from an uploaded transcript
- **AI layer** (Gemini, with OpenAI as fallback) that picks which of the engines' results answer a student's question
- **Grounding technique:** A "Fact Pack" of pre-verified data points is injected into the prompt. The model returns only the ids of the facts that answer the question, and the app shows the engines' own text for them, so no model-written academic statement reaches the student.
- **Stack:** Next.js (full-stack React) on Vercel, Supabase (managed PostgreSQL, queried with `@supabase/supabase-js`; migrations in `supabase/migrations/`), Clerk for authentication, and Python for the ML training and evaluation code in `ml/`

---

## 10-Week Semester Schedule

| Weeks | Focus |
|-------|-------|
| **01–03** | Brainstorm and research, architecture and UF data, start frontend, draft interest survey |
| **04–05** | Build out core features (audit engine, scheduler, transcript parser), continue frontend, database, auth |
| **06–08** | Integrate frontend with backend and AI + RAG, connect ML recommendations, remaining features |
| **09** | Testing, QA, fix issues |
| **10** | Polish, deploy, document |

---

## Repository Structure
```
gatoradvisor-ai/
├── .github/            # PR/issue templates, CODEOWNERS
├── app/                # Next.js pages and API routes
├── components/         # UI components
├── lib/
│   ├── engines/        # Audit, scheduler, ranking
│   ├── transcript/     # Transcript parser
│   ├── ai/             # Gemini/OpenAI, Fact Pack, fact selection
│   └── server/         # Route helpers, Supabase client, services used by app/api
├── supabase/           # Migrations, seed data and schema checks
├── ml/                 # Python recommendation training and evaluation
├── data/               # UF catalog and requirement data (generated; see scraper/README.md)
├── scraper/            # Python scraper that builds data/
├── tools/              # Catalog loader, RMP collector, mock builders
├── e2e/                # Playwright specs
└── docs/
```

Frontend routes, layouts, component folders, and file ownership are in [docs/frontend.md](docs/frontend.md).

---

## Getting Started
Needs Node 24.

```bash
git clone <repo-url>
cd GatorAdvisorAI
cp .env.example .env.local      # values from Haadi or Braydin, privately
npm install
npm run dev
```

With `NEXT_PUBLIC_API_MOCKS=true` (the default in `.env.example`) every screen runs on synthetic data and no database is needed. To use the real backend for some endpoints, list them in `NEXT_PUBLIC_API_LIVE` (for example `/api/profile,/api/coursework`) and restart; set `NEXT_PUBLIC_API_MOCKS=false` to use it for everything. Endpoints are documented in [docs/api-contracts.md](docs/api-contracts.md).

Checks: `npm run check`, `npm test` (vitest's default 5 s timeout is enough on a normal machine) and `npm run test:e2e`. Tests against the real database only run with `LIVE_DB=1` (see the files ending `.live.test.ts`).

---

## Deploying

The app is a standard Next.js server (Node runtime). It currently runs on Vercel at `https://gatoradvisorai.haadirattansi.dev`, on Clerk **Development** keys (per #80), so it is **not for real students** until a Clerk production instance exists. Supabase has **no backups** on its current plan. The learned recommendation model is **off** (`RECOMMENDATIONS_MODEL` unset or `off`). Tracking: <https://github.com/users/haad1r/projects/1>; rollout steps in #80.

1. **Environment variables** (never commit values):
   - `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`
   - `NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in`, `NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up`
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (server only)
   - `NEXT_PUBLIC_API_MOCKS=false`, `NEXT_PUBLIC_API_LIVE=` (empty)
   - `RECOMMENDATIONS_PROVENANCE_KEY` (secret, the same on every server; it verifies recommendation list and feedback provenance)
   - optional: `NEXT_PUBLIC_SHOW_RMP`, the `AI_DAILY_*` limits, and `GEMINI_API_KEY` for the AI advisor ([docs/advisor/setup.md](docs/advisor/setup.md))
   `NEXT_PUBLIC_*` values are baked in at build time, so rebuild after changing them.
2. **Clerk:** add the deployed URL to the Clerk app's allowed origins and redirect URLs, and follow the dashboard steps in [docs/ufl-access.md](docs/ufl-access.md). Use a production instance: a development one is not really UF-only.
3. **Supabase:** the `catalog` schema must be exposed (Project Settings, API, exposed schemas), and every migration applied (apply by `supabase db push`, never by pasting SQL into the dashboard). **Order matters for plans:** `20261202090000_plan_programs_summers.sql` adds `plans.program_ids` and `plans.summer_terms`. Apply it before deploying code that saves a plan with its own programs or summers (New plan page). Reads still work without it (a missing-column error falls back to the older columns), but those saves fail until it is applied. Load the catalog with `tools/db/load_catalog.py`; load dates are in [docs/database.md](docs/database.md).
4. **Data files:** the API reads `data/` at run time; `next.config.ts` already includes those files and the PDF worker. The build warns that `lib/engines/catalog/load.ts` makes it trace the whole project, which makes server bundles larger; watch the function size limit.

**Known gaps before a public launch:** no person has reviewed the course tags (`tags_v2` was an AI review approved by `fanggs`), there is no source for class meeting times (the registration check uses UF's 18-credit maximum, which some colleges change), and the production Clerk instance, the backup decision is still open (#80). The advisor runs on Gemini's free tier by choice (no billing): the quota is small, and when it runs out the advisor shows engine-only answers.

**Never commit `.env.local`, API keys, or real student transcripts.**

---

## Contributing
Work on a branch and open a pull request; `main` needs one approving review, and CI must pass (lint, types, tests, build). File ownership is in [docs/frontend.md](docs/frontend.md).
