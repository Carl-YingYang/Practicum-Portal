# Continuation Report — Shared Registration, Supervisor Approval & Demo Recovery

Branch `feat/mvp-supabase`. Companion to `docs/ACCOUNT_ACTIVATION_REPORT.md`.

## Audit findings (before any change)

1. **Demo/test data failure root cause:** `seedPortal` inserted the demo
   report-header `SchoolAsset` rows *before* the transaction creating
   `PortalSchool("practo")`. On fresh databases the insert violated the
   foreign key and was silently swallowed, so fresh setups got broken report
   headers and orphaned storage objects; existing deployments looked fine —
   hence "intermittent". Demo account rows themselves are transactional.
2. Coordinator-created accounts start as `invited` with a temp password
   (`PortalAccount.status` mirrors the profile lifecycle), then change it at
   first sign-in. Single-use invitations (hashed tokens, 14-day expiry) let
   invited people set their own password. `createStudent` already supports
   unplaced students (`companyId: ""`, `supervisorId: null`).
3. `upsertCompany` already implements case-insensitive company match-or-create.

## What changed

### 1. One shared registration link (school-scoped)
- New `PortalRegistrationLink` model — exactly one row per school, storing
  **only the SHA-256 token hash**; additive migration
  `20261219090000_registration_links`.
- Coordinator-only API `GET/POST /api/registration-link`: generate/regenerate
  (raw link returned exactly once), close/reopen registration, status
  inspection. Regenerating invalidates the previous link immediately;
  disabling keeps the link but stops it from working.
- Generator UI lives in the **Account Directory** header ("Registration link"
  button with an Active/Disabled status dot) — status line, copy button,
  regenerate with the once-only display and a plain-language explanation that
  a lost link is recovered by regenerating.

### 2. Public registration experience (`/register`)
- New public page validating the token before anything is shown, then
  **"What type of account are you registering?"** with two card choices
  (Student / Company Supervisor). No coordinator option anywhere; the server
  rejects any other role.
- **Students** register with the existing model's fields (student number,
  course, section, school year, optional required hours), get an **active**
  account immediately (they only see their own records until placed), are
  created **unplaced** (`companyId: ""`, no supervisor) and appear in the
  coordinator's Students area for placement. They are bound to the school that
  issued the link — client input cannot choose school or coordinator.
- **Company supervisors** register with name/email/password, company
  affiliation (existing company pick-list from the link validation, or a new
  company by name), optional position and contact number. Company matching is
  case/spacing-insensitive via the existing `upsertCompany` semantics, so no
  duplicate companies are created. New supervisors start **pending**.
- Registration commands run through `executeSystemCommand` — the same
  transaction shell, school lock and `authorizeCommand` permission gate as
  session commands, with a server-constructed coordinator actor. The client
  can never choose which command runs.

### 3. Pending approval lifecycle
- `AccountStatus` gains `"pending"` (badge "Pending approval"); login and
  sessions block `pending` and `disabled`, while preserving the legitimate
  `invited` temp-password flow (regression found and fixed during testing).
- Account Directory: pending accounts show the badge and an **Approve access**
  action (reuses `setAccountStatus`); approval lets the person sign in with
  the password they chose at registration.

### 4. Demo/test data recovery
- Seed now creates the `PortalSchool` row before the demo-logo block and
  upserts the school in the transaction — fresh databases seed report logos
  reliably (verified by an explicit test assertion).

### 5. Compatibility
- Existing single-use invitations are untouched and remain valid until
  expiry; the shared link coexists as the self-serve path. Registration
  rejects emails that already belong to any account (duplicate prevention,
  both domain-level and DB-unique).

## Trade-offs
- The raw registration link is shown **once** at generate/rotate; a lost link
  is recovered by regenerating (which immediately invalidates the old link).
  Raw secrets are never stored or displayed again after refresh.
- Students gain immediate access (low risk: no placement, own records only);
  supervisors require explicit approval because they would see student
  records. Both recommendations follow the existing status model rather than
  inventing new states.

## Database migrations created
- `20261219090000_registration_links` — additive only; reviewed SQL; safe with
  `npx prisma migrate deploy`.

## Tests actually executed (all green)
- `npm run typecheck` · `npm run lint` (0) · `npm test` (unit) ·
  `npm run build`
- `npm run test:registration` (new, 14 checks): fresh-seed demo recovery incl.
  report logos, coordinator-only link management, public validation, student
  E2E (register → sign in → visible unplaced to coordinator), duplicate email,
  coordinator-role rejection, supervisor pending → blocked sign-in → approval
  → sign-in, new-company dedupe, existing-company match, rotation
  invalidation, disabled link rejection.
- `npm run test:invitations` (8) · `npm run test:integration` (9) ·
  `npm run test:reports` · `npm run test:templates` ·
  `npm run test:connected` · `npm run test:phase2` (6)

## Known limitations
- No email delivery is configured; the shared link is copied from the
  generator (and invitations likewise). Wiring a mailer can reuse the same
  endpoints.
- Pending supervisors are visible to the coordinator but cannot sign in or
  receive form assignments until approved.

## Manual configuration required
`npx prisma migrate deploy` only.
