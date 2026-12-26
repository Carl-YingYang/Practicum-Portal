# Setup

Practicum Portal runs on Next.js 16 with Supabase PostgreSQL and Supabase
Storage (private bucket). Windows 11 + PowerShell is the reference
environment; every command below works there and on macOS/Linux.

## Prerequisites

- Node.js 22 or newer and npm
- A Supabase project (free tier works)

## 1. Create the Supabase project

1. Go to <https://supabase.com/dashboard> and create a new project.
2. Project Settings → Database → Connection string → copy the **pooled** URL
   (Session Pooler, port 5432). This is `DATABASE_URL` (local dev) and also
   works as `DIRECT_URL`. For serverless deployments (Vercel) use the
   Transaction Pooler URL (port 6543) with `?pgbouncer=true&connection_limit=1`
   appended as `DATABASE_URL`, and keep the Session Pooler URL as `DIRECT_URL`.
3. Project Settings → API → copy the Project URL (`SUPABASE_URL`) and the
   **service_role** secret (`SUPABASE_SERVICE_ROLE_KEY`). The service key is
   server-only: never commit it, never put it in a `NEXT_PUBLIC_*` variable.
   The private storage bucket `practo-private` is created automatically by
   `npm run db:setup`; you can also create it manually under Storage with
   **Public bucket = OFF**.

## 2. Environment variables

Copy `.env.example` to `.env` and fill in the values:

| Variable | Example | Where to get it |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql://postgres.ref:pw@aws-0-region.pooler.supabase.com:5432/postgres` | Supabase → Database → pooled connection string |
| `DIRECT_URL` | same as above | Supabase → Database → pooled connection string |
| `APP_ENV` | `development` | choose `development`, `testing`, or `production` |
| `ENABLE_DEMO_LOGIN` | `true` for development only | ignored in production |
| `APP_ORIGIN` | `https://your-app.vercel.app` | deployed origin (optional locally) |
| `SUPABASE_URL` | `https://ref.supabase.co` | Supabase → API |
| `SUPABASE_SERVICE_ROLE_KEY` | `sb_secret_...` | Supabase → API → service_role |
| `SUPABASE_STORAGE_BUCKET` | `practo-private` | created by setup |
| `PORTAL_STORAGE_MB` | `512` | per-school storage budget |
| `PORTAL_STUDENT_UPLOAD_MB` | `25` | per-student upload budget |
| `PORTAL_STUDENT_MAX_IMAGES` | `40` | per-student image cap |
| `BOOTSTRAP_COORDINATOR_EMAIL` | `coordinator@school.edu` | optional; used by `db:bootstrap` |
| `BOOTSTRAP_COORDINATOR_NAME` | `Registrar Coordinator` | optional |
| `BOOTSTRAP_COORDINATOR_PASSWORD` | `url-safe-password` | optional; generated if absent |
| `BOOTSTRAP_SCHOOL_NAME` | `My School` | optional |
| `TEST_DATABASE_URL` | `postgresql://...127.0.0.1...` | optional external test database |

## 3. Install and initialize

```powershell
npm install
npx prisma migrate deploy
npm run db:bootstrap   # creates the school + first coordinator account
npm run db:seed:demo   # optional: fictional demo accounts (testing only)
npm run dev
```

`npm run db:setup` combines the migration, storage-bucket initialization and
demo seeding in one step and is safe to repeat; ordinary setup never resets
existing records. Sign in with the coordinator credentials printed by
`db:bootstrap` (or written to `.seed-credentials.json` for demo accounts),
then create student and supervisor accounts from the portal.

## Troubleshooting

- **P1001 cannot reach the database** — use the Session Pooler URL (port
  5432) for `DIRECT_URL`; direct port 5432 connections without the pooler
  are blocked on many networks.
- **Project paused after a week of inactivity** — free Supabase projects
  pause automatically; restore them from the dashboard.
- **Database read-only** — free projects become read-only above 500 MB;
  remove old files or upgrade.
- **No automatic backups on the free tier** — export important data
  yourself before destructive changes.
- **Password errors when connecting** — database passwords must be
  URL-safe (letters, digits, `-`, `_`); change it in Supabase → Database if
  it contains special characters.


## Full database backup and restore (pg_dump)

Backup everything (run this on a machine that can reach the database; the
connection string is the DATABASE_URL value, never stored in git):

    pg_dump --format=custom --file=practicum-backup.dump "$DATABASE_URL"

Restore into a fresh database (creates tables and data exactly as they were):

    createdb "$RESTORE_DATABASE_URL" || true
    pg_restore --clean --if-exists --dbname="$RESTORE_DATABASE_URL" practicum-backup.dump

Notes:
- `--format=custom` keeps the dump compressed and restorable in one command.
- Do NOT run `npm run db:reset:test` against anything but a local test
  database; it deletes records.
- After restoring, run `npx prisma generate` locally if you switched
  versions, and `npm run db:migrate` to confirm the schema is current.
- In Supabase, the same dump works against the session pooler URL; keep the
  service-role key out of the dump command line.
