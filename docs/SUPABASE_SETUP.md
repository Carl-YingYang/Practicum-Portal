# Supabase setup guide

The portal uses **Supabase PostgreSQL** as the single authoritative application
database and a **private Supabase Storage bucket** for every file (report
evidence, scanned documents, blank/completed Word formats, generated DOCX/ZIP
exports). This guide covers the first-time setup and the day-to-day commands.

## 1. Create the project and collect credentials

1. Create a new Supabase project (the mock/testing project).
2. **Database → Connection string**: copy the pooled connection string for
   your runtime:
   - Local development / long-running Node host: **Session Pooler** URL
     (`...pooler.supabase.com:5432/postgres`).
   - Serverless deployments: **Transaction Pooler** URL with `?pgbouncer=true`.
3. Use that pooled URL as `DATABASE_URL`. Set `DIRECT_URL` to the same value
   (the Session Pooler accepts the session-mode migrations Prisma runs).
4. **Project Settings → API**: copy the project URL (`SUPABASE_URL`) and the
   `service_role` secret (`SUPABASE_SERVICE_ROLE_KEY`). The service-role key
   bypasses Storage authorization, so it must stay server-side only and must
   never appear in a `NEXT_PUBLIC_` variable, repository file or browser bundle.

## 2. Configure the environment

```bash
cp .env.example .env
```

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Runtime PostgreSQL connection (pooler). |
| `DIRECT_URL` | Migration connection used by `prisma migrate deploy`. |
| `APP_ENV` | `testing` enables demo sign-in and test resets; `production` disables both. |
| `ENABLE_DEMO_LOGIN` | Must be `true` **and** `APP_ENV=testing` for the demo buttons. |
| `APP_ORIGIN` | Public HTTPS origin for CSRF origin checks on deployed hosts. |
| `SUPABASE_URL` | Storage REST base URL. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side storage access (never client-side). |
| `SUPABASE_STORAGE_BUCKET` | Bucket name; defaults to `practo-private`. |
| `PORTAL_STORAGE_MB` | Per-school file budget (templates + versions + assets). |
| `PORTAL_STUDENT_UPLOAD_MB` | Per-student evidence/reviewed upload budget. |
| `LOCAL_STORAGE_DIR` | Optional override for the local storage folder driver. |

Never commit `.env`, `.env.local`, `.seed-credentials.json` or the reference
PDF/images; all of them are git-ignored.

## 3. Initialize the database, bucket and seed

```bash
npm run db:setup
```

The script, in order:

1. Validates that `DATABASE_URL` / `DIRECT_URL` are PostgreSQL URLs and that
   the service-role key is not sourced from a `NEXT_PUBLIC_` variable.
2. Applies the PostgreSQL migration history with `prisma migrate deploy`
   (baseline: `prisma/migrations/20261210000000_postgres_baseline`). It never
   resets an existing database.
3. Creates the **private** Storage bucket (`practo-private`) when the
   service-role credentials are configured; the call is idempotent (an
   existing bucket is left untouched).
4. Seeds mock data idempotently. If the database already holds a school, the
   seed is a no-op. On a fresh database it creates exactly three fictional
   mock accounts (student1 / supervisor1 / coordinator1 `@example.test`), one
   sample company, the placement, attendance records, journals in different
   review states and one evaluation. Generated passwords land in the
   git-ignored `.seed-credentials.json`.

Reset is only available with `APP_ENV=testing` and is never part of ordinary
setup (`npm run db:reset:test`).

**No Supabase project yet?** `npm run db:local` boots an embedded PostgreSQL
cluster inside the repository (git-ignored `.pgdata-local`), writes the
connection into `.env.local` and `npm run db:setup` proceeds identically.
Storage falls back to the git-ignored `.storage-data` folder driver, which
implements the same contract as the Supabase driver.

## 4. How files are stored

- PostgreSQL keeps metadata only (name, MIME, size, caption, rotation, order,
  content hash) plus the randomized object key
  `<schoolId>/<scope>/<uuid>.<ext>` — never the bytes.
- Uploads go through `src/server/storage/object-store.ts` after MIME/extension
  and content validation (PDF magic bytes, DOCX package inspection, image
  normalization) and per-school/per-student quota checks.
- Downloads return **short-lived signed URLs** (5 minutes) and are issued only
  after the route verified the session, school, report ownership/assignment
  and role. The browser never receives a storage path that it could use
  directly, and object keys are never accepted from client input.
- Deleted assets and old export bundles delete their storage objects; failed
  uploads are cleaned up when the database transaction fails.

## 5. Migration history policy

- The SQLite migration history is archived in
  `prisma/migrations-sqlite-archive/` and must never run against PostgreSQL.
- New schema changes are ordinary Prisma migrations
  (`npm run db:migrate` locally with a disposable database, or
  `npx prisma migrate diff` + a hand-checked migration for shared hosts) and
  are applied to Supabase with `prisma migrate deploy` via `DIRECT_URL`.

## 6. Testing

`npm run test:pg` boots a disposable PostgreSQL database (embedded cluster or
`PRACTO_TEST_PG_URL`), applies the real migrations and verifies: idempotent
seeding, coordinator-only provisioning, first-login password replacement,
session invalidation on disable, restart persistence, cross-school isolation
and private-storage authorization (including forged-token rejection).
`tests/server-harness.cjs` gives every existing integration/browser suite the
same disposable PostgreSQL database, so the full battery in the README runs
without touching your Supabase project.

## 7. Roles and provisioning

- Accounts exist only through coordinator provisioning: **Create account** on
  the login screen verifies coordinator credentials (or the testing-coordinator
  shortcut while `APP_ENV=testing`), then opens the existing coordinator forms.
  Students and supervisors cannot register; there is no public registration
  endpoint and the server rejects provisioning commands from any other role.
- Newly created accounts are persisted in PostgreSQL with scrypt password
  hashes only, marked `invited`, and must replace the temporary password at
  first login. Duplicate emails are rejected across all roles.
- Disabling or resetting an account deletes its sessions immediately.
