# Practo — connected testing platform

Practicum management for students, supervisors and coordinators. The `practo/testing-platform` branch now uses one Next.js application with **Supabase PostgreSQL** as the authoritative database (accounts, sessions, school records, reports, template versions and assignments), **private Supabase Storage** (`practo-private`) for report files, server sessions and authorized APIs. White is the default surface; charcoal is optional, with school colors used as secondary accents.

The latest form workflow adds safe Trash/Restore, editing history, checked sample Word output, batch assignment and a finished demo. See [Form workflow and verification](docs/FORM_WORKFLOW.md) for instructions, resource limits and migration boundaries.

This is a testing prototype. Use fictional data. Demo access and shared reset are explicitly gated by server environment flags.

## Run locally

Node.js 22+ and npm are recommended. Install and start from this branch:

```bash
git switch practo/testing-platform
git pull --ff-only origin practo/testing-platform
npm ci
cp .env.example .env   # then fill in your Supabase PostgreSQL credentials
npm run db:setup       # validates env, applies PostgreSQL migrations, seeds mock data
npm run dev
```

Open http://localhost:3000. Use the visible **Testing accounts** buttons to try Student, Supervisor or Coordinator. Seed setup creates a private `.seed-credentials.json` file for regular password sign-in; it is git ignored and must never be committed or uploaded. Seeding preserves existing data. `npm run db:reset:test` explicitly resets shared sample data when `APP_ENV=testing`.

**No Supabase project yet?** `npm run db:local` boots an embedded local PostgreSQL cluster (data in the git-ignored `.pgdata-local` folder) and points the git-ignored `.env.local` at it; `npm run db:setup` then works exactly the same way. File uploads fall back to the git-ignored `.storage-data` folder driver whenever `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` are not configured; fill them in to store files in the private Supabase bucket instead. See [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md) for the full configuration guide.

The setup seeds **eight fictional mock accounts** (`coordinator.demo`, `supervisor.tech`, `supervisor.educ`, `student.cs01-03`, `student.educ01-02` `@example.test`) with two host organizations (Northstar Digital Services, Sample Learning Academy), two placement groups, one shared project per group with per-student contributions, a published report format with four assigned reports, attendance in completed/in-progress/running states, journals in different review states, evaluations and fictional sample evidence files — enough to exercise every workspace, including multi-student placements and the education course flow.

No separate Kimai, HR, forms server, API key, or browser extension is needed for attendance, journals, evaluations, and built-in forms. Optional external tool links remain ordinary links.

Existing SQLite installations: the application no longer reads SQLite. The historical SQLite migrations are archived under `prisma/migrations-sqlite-archive/` (see its README); initialize the PostgreSQL deployment with `npm run db:setup` and seed mock data. Preserve and back up any old SQLite file if you still need its contents.

## What changed

- **Document builder and guided writing**: report sections carry coordinator-defined mini-tasks; student answers are assembled into one formatted chapter. Course starter libraries (BSCS, BSIT, BSEd, BEEd, BSBA, Hospitality) create program-appropriate formats without code changes, and document format presets (sample / institutional / custom margins and spacing) drive the Word export.
- **Multi-student placements**: reusable placement groups connect one host organization with supervisors and students; shared company profiles (history, mission, vision, core values, structure, policies) and shared projects render automatically in every member's report while contributions, journals, attendance, evaluations and evidence stay strictly per student. Batch export produces one ZIP with a separate DOCX per student.
- **Supabase PostgreSQL persistence**: the Prisma datasource targets PostgreSQL (`DATABASE_URL` runtime, `DIRECT_URL` migrations) with a clean baseline migration; a clean PostgreSQL migration history replaces the archived SQLite one.
- **Supabase Storage**: report evidence, reviewed documents, template Word/example files and generated exports live in the private `practo-private` bucket; PostgreSQL stores metadata and object keys only. Downloads use short-lived signed URLs issued only after school/role/ownership checks. Without Supabase Storage credentials a local folder driver keeps the same contract.
- **Coordinator-controlled provisioning**: only coordinators can create accounts (server-enforced); temporary passwords are shown once, first-login replacement is required, disabling an account invalidates its sessions, and duplicate emails are rejected across roles.
- [Connected practicum workflow](docs/CONNECTED_WORKFLOW.md): one coordinator task workspace, direct form-to-report linking, fixed rubrics and requirement-specific responses, reopenable help, guided testing and bounded file storage.
- Report Builder: section templates, individual/combined dossiers, exact attendance bindings, evidence and editable versioned Word exports with grammarian-reviewed uploads.
- Validated form starters, conditional questions, response recovery and persistent notification read state with optional sound.
- Shared server persistence, hashed passwords, HTTP-only sessions, school/role ownership and retry-safe commands.
- All three login hero PNGs, subdued backgrounds, mobile-first sign-in and clear supervisor account creation.
- Daily, weekly or twice-weekly journal preferences under **School Settings → Journal schedule**. Old entries retain their cadence.
- Separate domain actions, client transport, server services, route handlers and shared form fields.

See [the writing/workflow guide and upgrade steps](docs/WRITING_ASSISTANT.md), [implementation plan](docs/WRITING_AND_WORKFLOW_PLAN.md), [implementation details](docs/CONNECTED_PLATFORM.md), [file inventory](docs/CHANGE_INVENTORY.md), and [verification](docs/VERIFICATION.md). Earlier UI improvements remain recorded in [the historical changelog](docs/TESTING_PLATFORM.md).

## Verify

```bash
npm run typecheck
npm test
npm run lint
npm run test:login
npm run build
npm run test:pg          # PostgreSQL persistence, provisioning and storage security
npm run test:integration
npm run test:browser
npm run test:workflow
npm run test:responsive
npm run test:pdf
npm run test:account-clock
npm run test:account-clock-ui
```

HTTP and browser tests create disposable PostgreSQL databases (an embedded cluster is started automatically; set `PRACTO_TEST_PG_URL` to reuse an external one), run their own servers, and clean up afterward. They never touch your development or Supabase database. Browser checks need Chromium once via `npx playwright install chromium`; the PDF geometry check additionally needs Python and PyMuPDF.

## Hosting

Deploy this single Next.js app on a Node host. Point `DATABASE_URL` at the Supabase Transaction Pooler URL (serverless) or Session Pooler (long-running), set `DIRECT_URL` for migrations, configure the `SUPABASE_*` Storage variables, then run `npm run db:setup`, `npm run build` and `npm run start`. Set `APP_ORIGIN` to the public HTTPS origin when behind a reverse proxy. Production sessions use secure cookies; `COOKIE_SECURE=false` is only for local HTTP testing.

Keep `APP_ENV=testing` and `ENABLE_DEMO_LOGIN=true` only for an intentionally disposable demonstration. For real accounts, use `APP_ENV=production` and disable demo login. Never expose the service-role key or database connection strings to the browser; the server resolves all storage access after permission checks.

### Professor templates and assignments

Use **Coordinator → Templates & Assignments** to upload the official blank Word format, publish immutable versions and assign reports. Students use **My Practicum Report**; supervisors open report review from **My Interns**. Published versions keep their own immutable Word snapshots, so later edits never change assigned reports. See [Professor template workflow and Word mapping](docs/PROFESSOR_TEMPLATES.md).
