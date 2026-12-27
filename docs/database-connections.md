# Database connections (Supabase Postgres)

One database, three kinds of access. Use the right URL for each — the
pooler is what keeps a whole class fast without exhausting connections.

## 1. Local development — direct connection

Long-lived, full privileges, migrations run here.

```
DATABASE_URL="postgresql://postgres:<PASSWORD>@db.<PROJECT-REF>.supabase.co:5432/postgres"
```

- Port **5432**, host starts with `db.` — direct, no pooler.
- Use this for `prisma migrate` and local `npm run dev`.
- If your network blocks port 5432, use the session pooler on 5432
  (host `aws-0-<REGION>.pooler.supabase.com`, user
  `postgres.<PROJECT-REF>`).

## 2. Self-hosted server (Docker / VPS / campus box) — pooler, transaction mode

The Next.js server opens and closes many short queries; a pooled URL
reuses a handful of real Postgres connections instead of one per student.

```
DATABASE_URL="postgresql://postgres.<PROJECT-REF>:<PASSWORD>@aws-0-<REGION>.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=10"
DIRECT_URL="postgresql://postgres:<PASSWORD>@db.<PROJECT-REF>.supabase.co:5432/postgres"
```

- Port **6543** = transaction-mode pooler (PgBouncer).
- `?pgbouncer=true` tells Prisma not to use features PgBouncer can't do
  (prepared statements / advisory locks).
- `connection_limit=10` per server process is enough for a class of 300.
- Keep `DIRECT_URL` (direct 5432) for `prisma migrate deploy`.

## 3. Vercel / serverless — pooler, transaction mode (same URL)

Serverless functions scale to many instances; without the pooler each
instance would burn Postgres connections.

```
DATABASE_URL="postgresql://postgres.<PROJECT-REF>:<PASSWORD>@aws-0-<REGION>.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=5"
DIRECT_URL="postgresql://postgres:<PASSWORD>@db.<PROJECT-REF>.supabase.co:5432/postgres"
```

- Same pooled 6543 URL; `connection_limit=5` per function instance.
- Set both `DATABASE_URL` and `DIRECT_URL` in the Vercel project env.
- Never run migrations from a serverless function — use `DIRECT_URL`
  from your machine or CI.

## Summary

| Where | URL | Port | Notes |
| --- | --- | --- | --- |
| Local dev + migrations | direct `db.<ref>.supabase.co` | 5432 | full privileges |
| Server | pooler `aws-0-<region>.pooler.supabase.com` | 6543 | `pgbouncer=true&connection_limit=10` |
| Vercel serverless | pooler (same) | 6543 | `connection_limit=5` per instance |

The local test harness (`tests/server-harness.cjs`) ignores Supabase
entirely and boots its own disposable Postgres — set nothing.
