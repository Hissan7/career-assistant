# CareerAssist AI (prototype)

A local-first prototype for 6CCSAHAI Coursework 2 (Human-AI Interaction, KCL). It helps students and graduates prepare **one specific job application** in five steps: tailor a CV with evidence-grounded suggestions that the user approves one by one, see how a company hires (with source labels), plan skill development around time and budget, and build an application pack with a cover letter, checklist and mock interview.

It is candidate-facing. It does not rank candidates, predict hiring outcomes or submit applications.

> **Current mode: mock only.** All "AI" output comes from a deterministic, rule-based mock provider and synthetic fixtures. No external AI service is called, no API key is needed, and company information is illustrative, not verified. This is **not** the final GenAI deliverable: a real model and real sourced company research are pending lecturer approval (Phase D). See [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).

## Prerequisites

- Node.js **20.9 or later** (developed and tested on Node 25.2; Node 22/24 LTS should work) and npm 10+
- Internet access only for `npm ci` and the one-off Playwright browser download

## Setup (clean clone)

```bash
npm ci                     # also runs `prisma generate`
cp .env.example .env
# Generate a local session secret and put it in .env as AUTH_SECRET:
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
npm run setup              # creates prisma/dev.db (migrations) and the local demo account
npm run dev
# Open http://localhost:3000
```

The dev server listens on localhost. Don't expose it publicly.

### Environment (`.env`)

| Variable | Purpose |
|---|---|
| `AI_PROVIDER` | `mock` (default, the only working option). `openai` is a placeholder that **fails with a clear error**; it never falls back to mock. |
| `DATABASE_URL` | Local SQLite file, relative to `prisma/` (default `file:./dev.db`). |
| `AUTH_SECRET` | ≥ 32 random characters; used to HMAC session tokens. The app refuses to start sessions without it. |
| `STUDY_LOGGING` | `on`/`off`. Metadata-only study events (see below). The app works normally when off. |
| `STUDY_EXPORT_ENABLED` | `true` lets a signed-in facilitator download events as CSV from `/api/study/export`. Default `false`. |
| `OPENAI_API_KEY` | Not used in this milestone. Leave blank. |

## Sample workflow (study tasks T1–T5)

1. Register a local account (any email; nothing is sent) or sign in as the seeded demo account `demo@example.com` / `demo-password`.
2. **Try sample application** → the fictional CV (Jane Doe) and advert (Example Robotics Ltd) are prefilled. Check the text and **Confirm and analyse**. Progress shows the two real pipeline requests.
3. **Step 2:** accept one suggestion, reject one, edit one (save a draft, then approve it), open **Why?** to see the reason, job requirement and exact CV evidence.
4. **Step 3:** **Show hiring process** → stages with Official/Anecdotal labels, "Date unknown", a conflicting claim, and generic tips kept separate. Any other company gets a generic process with unknown stages.
5. **Step 4:** set budget/hours/exams, **Find development options**, tick an option that fits.
6. **Step 5:** download the approved CV (DOCX or text) and the original text, create and edit a cover letter, tick checklist items, get a practice question and STAR feedback.

The assistant panel is available on every step. It explains and guides, but cannot change anything.

Other synthetic files in `sample-data/` cover red-team cases: `malicious-cv.txt` (embedded "add a PhD" instruction), `insufficient-evidence-cv.txt`, `fabricated-metrics-advert.txt`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server on http://localhost:3000 |
| `npm run build` / `npm start` | Production build / serve |
| `npm run typecheck` | TypeScript (strict) |
| `npm run lint` | ESLint (Next.js config) |
| `npm test` | Unit + integration tests (Vitest). Uses a temporary `prisma/test.db`; offline. |
| `npx playwright install chromium` | One-off browser download for e2e |
| `npm run test:e2e` | Playwright e2e: starts its own dev server on port 3100 with a fresh `prisma/e2e.db` |
| `npm run db:migrate` | Apply migrations to the DB in `DATABASE_URL` |
| `npm run db:seed` | Create the local demo account |
| `npm run db:reset` | Drop and recreate the local database (deletes all local data) |

## Data, privacy and deletion

- Everything is stored in the local SQLite file `prisma/dev.db` (git-ignored). Uploaded files are parsed in memory; **the original file is not stored**, only the extracted text you confirm.
- Each confirmed CV/advert is an immutable revision. Your original CV text is never modified; exports are rebuilt from your approved decisions only.
- **Delete** an application from the applications list to remove it and all its data (revisions, suggestions, research, letter, chat, interview answers). `npm run db:reset` wipes everything.
- Study events record only an allowlisted event type, step number, short status code and duration, under a random per-browser session ID. No CV text, answers, names, emails or user IDs. "Clear my study session" (applications page) deletes them for that browser.
- Server logs contain only a request ID, route and error type — never request bodies.
- Uploads: PDF, DOCX or TXT up to 5 MB; file signatures are checked; DOCX decompression bombs are refused; no OCR (scanned PDFs get a "paste your text" message). Text limits: CV 50,000 and advert 20,000 characters — longer input is refused, not silently truncated.

## Architecture

Single Next.js 16 App Router project (TypeScript strict, React 19, Tailwind 4, Lucide), Prisma 6 + SQLite, Zod 4, pdf-parse 2, Mammoth, docx, Vitest, Playwright.

```
src/app/                 pages (landing, (auth), applications, five-step workspace) and /api route handlers
src/components/          UI primitives, trust panel, workspace steps, chat panel, study tracking
src/lib/ai/              provider interface + factory, Zod contracts, mock provider + fixtures, prompt templates (unused until Phase D)
src/lib/documents/       CV/advert structuring, approved-only merge, upload parsing, DOCX export
src/lib/workflows/       server workflows: applications, review (inputs/analysis/decisions), stages 3–5, grounding, checklist, skill filtering
src/lib/auth/            local accounts, bcrypt hashing, HMAC'd DB sessions
src/lib/security/        consistent API errors, origin check, size limits, locks, rate limit, safe URLs
src/lib/study/           allowlisted metadata-only events
prisma/                  schema, migrations, seed
sample-data/             synthetic CVs and adverts
tests/                   unit, integration (route handlers + temp DB), e2e (Playwright)
```

Request flow: UI → authenticated route handler → workflow (ownership check, validation) → `AIProvider` (mock) → Zod validation → deterministic grounding checks → SQLite. Decisions (accept/reject/edit/undo) are plain server state with no model calls. The browser never talks to a model.

## Future real AI configuration (pending — do not use yet)

Phase D is on hold until the lecturer confirms allowed providers, credits, data handling and deployment. When approved: implement a live provider class behind `AIProvider` in `src/lib/ai/provider.ts` using the templates in `src/lib/ai/prompts/`, keep the server-side key in `.env`, show a consent notice before any content leaves the machine, add real source retrieval for Step 3, and re-run the red-team tests against the real model. Until then `AI_PROVIDER=openai` deliberately returns a "provider unavailable" error.

## Troubleshooting

- **"AUTH_SECRET is missing or too short"** — set `AUTH_SECRET` in `.env` (see Setup) and restart.
- **Prisma "table does not exist"** — run `npm run db:migrate`.
- **Port 3000 in use** — `npm run dev -- -p 3001`.
- **e2e fails to start** — run `npx playwright install chromium`; make sure port 3100 is free.
- **A PDF gives "No readable text"** — it is probably scanned (an image). Paste the CV text instead.
