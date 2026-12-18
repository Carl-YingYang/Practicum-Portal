# Practicum Portal

One source of truth for practicum hours, weekly journals, supervisor sign-off
and a coordinator-formatted practicum report exported as Word.

- Stack: Next.js 16 (App Router), React 19, TypeScript, Tailwind v4, Prisma 6
  on Supabase PostgreSQL, Supabase Storage (private bucket), docx.
- Accounts: the coordinator creates every account; no public sign-up; forced
  password change on first login. Demo login only when `APP_ENV=testing` and
  `ENABLE_DEMO_LOGIN=true` (never in production).
- Data: one JSON school aggregate per school plus separate tables for accounts,
  sessions, receipts, reports and assets. File bytes live in the private
  storage bucket; PostgreSQL keeps metadata.

## Quick start

See [docs/SETUP.md](docs/SETUP.md). Short version:

```powershell
npm install
npx prisma migrate deploy
npm run db:bootstrap   # school + first coordinator
npm run db:seed:demo   # optional fictional demo accounts
npm run dev
```

## Scripts

- `npm run dev` / `build` / `start` — app lifecycle
- `npm run typecheck` / `lint` / `test` — verification
- `db:migrate` (deploy), `db:migrate:dev`, `db:bootstrap`, `db:seed:demo`,
  `db:setup` (migrate + bucket + seed), `db:reset:test` (testing only)

## Structure

- `src/app/api/**` — route handlers (auth, portal commands, reports, storage)
- `src/domain/**` — pure domain engine (portal actions, hours, reports, sheets)
- `src/server/**` — persistence, permissions, storage, report services
- `src/components/portal/**` — screens per role (auth, coordinator, student,
  supervisor, reports)
- `src/lib/**` — shared types, selectors, csv/docx helpers
- `tests/**` — unit (node --test) and integration suites (embedded Postgres)

## Testing

`npm test` runs the unit suites. `npm run test:pg`, `test:reports`,
`test:phase2` run full server flows against an embedded PostgreSQL binary.
Set `TEST_DATABASE_URL` to target an external disposable database.

## The SYNC CHECKLIST

Any change to an engine action must touch ALL of: the action in
`src/domain/portal/actions/*.ts`, TS types in `src/domain/portal/types.ts` and
`src/lib/types.ts`, the zod schema in `src/server/command-schema.ts`, rules in
`src/server/permissions.ts` (including `scopedData`), `mutationNames`/`dataKeys`
in `src/domain/portal/snapshot.ts`, and every caller in components, scripts,
seed and tests. Missing one causes runtime 400s.
