# Plan Progress — fix/accounts-and-forms

Stack: Next.js 16 · React 19 · TypeScript · Prisma 6 · Supabase Postgres +
Storage · custom session auth (kept, not migrated to Supabase Auth).

## PHASE 1 — Stability — DONE (this branch)

### 1. Activation revert bug — FIXED
- `consumeInvitation` (src/server/invitations.ts) now updates the invitation
  token, the PortalAccount row AND the profile inside the school aggregate
  (stateJson) in ONE transaction under the school write lock with a revision
  bump, so nothing stale can overwrite the activation afterwards.
- `syncAccounts` (src/server/portal-service.ts) takes the pre-command
  snapshot (`prev`) and writes account fields only when the command actually
  changed the profile (diff prev->next). An untouched or stale profile can
  never revert an account row again.
- Test: `tests/account-stability.cjs` — new student -> invite -> activate ->
  unrelated command by the coordinator -> account stays active, personal
  password still works, temporary password rejected. PASS.

### 2. Snapshot polling — DONE
- New `GET /api/auth/revision` (session-authenticated): returns the school
  revision in a few bytes; 401 when the session or account is gone.
- `src/client/portal-client.ts`: the 5-second full-snapshot poll is replaced
  by a revision check every 60 s while the tab is visible; the full snapshot
  is fetched only when the revision changed. Refresh-on-focus is throttled to
  one full refresh per 15 s. A 401 signs the account out (disabled accounts
  still get signed out).
- Test: revision endpoint returns the revision, increments after commands,
  rejects unauthenticated calls. PASS (client timer logic reviewed; timers
  are not exercised by integration tests).

### 3. Lockout hardening — DONE (no schema change)
- Login lockout now keys by email + client IP (digest), so knowing someone's
  email no longer locks them out, plus a separate database-backed per-IP
  ceiling (30 failures / 15 min) against password spraying.
- Registration (validate + submit), invitation validation and account
  activation limits moved from the legacy in-memory Map to the
  database-backed limiter (`src/server/rate-limit.ts`, reuses the existing
  PortalLoginAttempt counter table — additive-only, no migration needed).
  The legacy in-memory limiter stays in the codebase untouched (flag rule).
- Tests: same email from another IP is not locked out; 30+ failures from one
  IP hit the per-IP ceiling. PASS.

### 4. Default supervisor capacity 5 -> 30 — DONE
- `createSupervisor` default and the supervisor form now use
  `DEFAULT_SUPERVISOR_CAPACITY = 30` (src/lib/types.ts). Coordinators can
  still edit capacity per supervisor in the supervisor form (existing).
- Legacy records without a capacity fall back to 30 at read time
  (assignment checks). No existing record was modified.
- **Supervisors still at capacity 5:** production data is not reachable from
  this sandbox, so a definitive list must be pulled from the live database.
  In the repository seed/demo data: Maria Santos, Elena Reyes and
  Antonio Dela Pena (src/lib/mock-data.ts, prototype fixtures) are
  explicitly at 5; the demo supervisor (DEMO Marisol Ventura) has no explicit
  capacity (effective default, now 30 at read time). For the live database:
  Account Directory -> "Export users CSV" includes capacity, or run
  `SELECT 1` style check via the supervisors list filtered on capacity = 5.

## Verification (executed on this branch)
- `npm run typecheck` — PASS
- `npm run lint` — PASS
- `npm test` (unit) — PASS
- `npm run build` — PASS
- `npm run test:stability` (NEW, 5 checks) — PASS
- `npm run test:invitations` (8) — PASS
- `npm run test:integration` (9) — PASS
- `npm run test:registration` (14) — PASS
- `npm run test:reports` — PASS
- `npm run test:templates` — PASS
- `npm run test:connected` — PASS
- `npm run test:phase2` (6) — PASS

## PHASE 2 — Sign-up and linking — NOT STARTED (per instruction: Phase 1 only)

## PHASE 3 — Simple forms — NOT STARTED

## PHASE 4 — Supervisor ease and final check — NOT STARTED
