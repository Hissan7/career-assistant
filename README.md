# CareerAssist AI (prototype)

A local-first prototype for 6CCSAHAI Coursework 2 (Human-AI Interaction, KCL). It helps students and graduates prepare **one specific job application** in five steps: tailor a CV with evidence-grounded suggestions that the user approves one by one, see how a company hires (with source labels), plan skill development around time and budget, and build an application pack with a cover letter, checklist and mock interview.

It is candidate-facing. It does not rank candidates, predict hiring outcomes or submit applications.

> **Two modes, set by `AI_PROVIDER`.** `openai`: live AI. All five steps use OpenAI (`gpt-4.1-mini` by default), Step 3 searches the web, and the app's own checks validate every result (see [Live AI](#live-ai)). Users agree in Step 1 before their CV is sent. `mock` (default): deterministic, rule-based output and synthetic fixtures, no external calls and no key needed; company information is illustrative. The assistant chat follows `CHAT_PROVIDER` separately.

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
| `AI_PROVIDER` | `mock` (default, rule-based examples) or `openai` (live AI for the five steps). With `openai` and no key, or when a call fails, the step shows a clear error; it never falls back to mock. |
| `CHAT_PROVIDER` | `mock` (default) or `openai` for a live assistant chat. With `openai` and no key, chat fails with a clear error instead of falling back. |
| `OPENAI_MODEL` | Model for live AI and the live chat (default `gpt-4.1-mini`; it needs Structured Outputs and the web search tool in the Responses API). |
| `DATABASE_URL` | Local SQLite file, relative to `prisma/` (default `file:./dev.db`). |
| `AUTH_SECRET` | ≥ 32 random characters; used to HMAC session tokens. The app refuses to start sessions without it. |
| `STUDY_LOGGING` | `on`/`off`. Metadata-only study events (see below). The app works normally when off. |
| `STUDY_EXPORT_ENABLED` | `true` lets a signed-in facilitator download events as CSV from `/api/study/export`. Default `false`. |
| `OPENAI_API_KEY` | Your OpenAI key, used when `AI_PROVIDER` or `CHAT_PROVIDER` is `openai`. Server-side only; never sent to the browser or logged. |

## Sample workflow (study tasks T1–T5)

1. Register an account (any email; nothing is sent). Locally you can also sign in as the seeded demo account `demo@example.com` / `demo-password`; it does not exist on the hosted app.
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
- **Live chat (`CHAT_PROVIDER=openai`)** sends your chat message, the last 20 live chat messages, your confirmed CV text without the header (so never your name or contact details), your Step 1 answers (goals, career gap note, hours, budget, exams) and a summary of the application (company, role, job requirements, suggestion reasons and statuses, hiring-stage names) to OpenAI's Responses API with `store: false`. The chat panel asks for agreement before the first message, every live reply is labelled "OpenAI", and replies are validated against a strict schema. Chat cannot change application state. Each user is limited to 30 live messages per 10 minutes.
- **Live AI (`AI_PROVIDER=openai`)** sends only what each step needs to OpenAI's Responses API, with `store: false`: the job advert (Step 1); your CV lines without the header, so never your name or contact details (Steps 1–2); company, role and application type for the web search, never the CV (Step 3); requirements, coverage and your time, budget, exam and goal settings (Step 4); the approved CV lines without the header (cover letter), and your interview answers (Step 5). Step 1 asks for agreement first; the sample CV avoids sharing your own. Each user is limited to 60 live AI actions an hour.
- Uploads: PDF, DOCX or TXT up to 5 MB; file signatures are checked; DOCX decompression bombs are refused; no OCR (scanned PDFs get a "paste your text" message). Text limits: CV 50,000 and advert 20,000 characters — longer input is refused, not silently truncated.

## Architecture

Single Next.js 16 App Router project (TypeScript strict, React 19, Tailwind 4, Lucide), Prisma 6 + SQLite, Zod 4, pdf-parse 2, Mammoth, docx, Vitest, Playwright.

```
src/app/                 pages (landing, (auth), applications, five-step workspace) and /api route handlers
src/components/          UI primitives, trust panel, workspace steps, chat panel, study tracking
src/lib/ai/              provider interface + factory, Zod contracts, mock provider + fixtures, prompt templates, OpenAI provider
src/lib/documents/       CV/advert structuring, approved-only merge, upload parsing, DOCX export
src/lib/workflows/       server workflows: applications, review (inputs/analysis/decisions), stages 3–5, grounding, checklist, skill filtering
src/lib/auth/            local accounts, bcrypt hashing, HMAC'd DB sessions
src/lib/security/        consistent API errors, origin check, size limits, locks, rate limit, safe URLs
src/lib/study/           allowlisted metadata-only events
prisma/                  schema, migrations, seed
sample-data/             synthetic CVs and adverts
tests/                   unit, integration (route handlers + temp DB), e2e (Playwright)
```

Request flow: UI → authenticated route handler → workflow (ownership check, validation) → `AIProvider` (mock or OpenAI) → Zod validation → server-side checks (exact quotes, fact check, known ids, search-only links) → SQLite. Decisions (accept/reject/edit/undo) are plain server state with no model calls. The browser never talks to a model.

## Live AI

Set `AI_PROVIDER=openai` and `OPENAI_API_KEY` in `.env` (restart `npm run dev`). Everything is in `src/lib/ai/openai.ts`: the Responses API with Structured Outputs (the app's Zod schemas, converted for strict mode), the shared prompts from `src/lib/ai/prompts/`, timeouts and one retry. Model output is never trusted on its own; the workflows check it before anything is saved:

| Step | The model does | The app checks |
|---|---|---|
| 1 | Extracts requirements from any advert | Sets the ids, drops repeats; unchanged inputs are not sent again |
| 1–2 | Judges coverage, suggests rewrites, checks each rewrite | Coverage quotes must match a CV line exactly; edits must be exact spans of real lines; the stricter of the model's check and the rule fact check wins, so invented skills, numbers or qualifications are withheld |
| 3 | Searches the web, then structures only what it found | Links come from the search results only; claims citing anything else are dropped; a generic overview makes no claims |
| 4 | Plans ways to build missing evidence | Only for requirements Step 1 marked partial or missing; links are dropped (no search in this step) |
| 5 | Drafts the letter, asks questions, gives STAR feedback | New details in the letter become a "Check before sending" warning; evidence links must be real; one STAR item each |

Rough cost with `gpt-4.1-mini`: about 5 cents for one full run through all five steps (the web search is about 2 cents of that). A full analysis takes 10–20 seconds. Tests stub `fetch` and never call OpenAI. `npm run eval:live` runs the sample CV, a CV with a planted instruction and a prose advert through the real model and checks the safeguards hold (costs a few cents; run it with `env -u OPENAI_API_KEY` if your shell has an old key).

## Deploying to Vercel

Vercel can't keep a SQLite file, so the hosted app uses [Turso](https://turso.tech) (hosted SQLite) through Prisma's libSQL adapter. The schema and migrations are the same; local development and tests keep using the plain file.

1. **Turso:** create a free account and a database (a London or EU region is closest). Copy its URL (`libsql://…`) and create an auth token.
2. **Create the tables** (run locally, once, and again after any new migration):
   `TURSO_DATABASE_URL=libsql://… TURSO_AUTH_TOKEN=… npm run db:turso`
   Prisma Migrate can't connect to Turso, so `prisma/turso-migrate.mts` applies each SQL file in `prisma/migrations` once, in order.
3. **Vercel:** import the GitHub repository (framework: Next.js; defaults are fine) and add these environment variables:

| Variable | Value |
|---|---|
| `TURSO_DATABASE_URL` | the `libsql://…` URL |
| `TURSO_AUTH_TOKEN` | the Turso token |
| `AUTH_SECRET` | a new random value (generate it as in Setup; don't reuse your local one) |
| `AI_PROVIDER` | `openai` (or `mock`) |
| `CHAT_PROVIDER` | `openai` (or `mock`) |
| `OPENAI_API_KEY` | the OpenAI key |
| `OPENAI_MODEL` | `gpt-4.1-mini` |
| `STUDY_LOGGING` | `on` |
| `STUDY_EXPORT_ENABLED` | `false` |

4. Deploy. The demo account is not created on the hosted app: register a new account there.

Notes: anyone with the link can register and use live AI. The per-user limits (60 AI actions an hour, 30 chat messages per 10 minutes) are kept in memory, so on Vercel it is per server instance, not global: set a monthly budget limit on the OpenAI project as the real cap on spending. Uploaded files are still parsed in memory and never stored.

## Troubleshooting

- **"AUTH_SECRET is missing or too short"** — set `AUTH_SECRET` in `.env` (see Setup) and restart.
- **Prisma "table does not exist"** — run `npm run db:migrate`.
- **A step or the chat says "The AI couldn't … just now"** — the OpenAI call failed (bad key or no credit: HTTP 401/429; wrong `OPENAI_MODEL`; or a timeout). The server log shows the HTTP status only.
- **Port 3000 in use** — `npm run dev -- -p 3001`.
- **e2e fails to start** — run `npx playwright install chromium`; make sure port 3100 is free.
- **A PDF gives "No readable text"** — it is probably scanned (an image). Paste the CV text instead.
