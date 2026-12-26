# Plan Progress — fix/accounts-and-forms

Stack: Next.js 16 · React 19 · TypeScript · Prisma 6 · Supabase Postgres +
Storage · custom session auth (kept).

## PHASE 1 — Stability — DONE (commit 7cef311)
Transactional activation, syncAccounts prev-diff, revision-only polling,
email+IP lockout (DB-backed), supervisor capacity 30. All suites passed.

## PHASE A — Remove what we do not need — DONE ✅
Tag before-report-removal created + pushed. Deleted entirely: report builder
(student "My Practicum Report"), coordinator Report Format + Report Center +
exports, Word-template system (Templates & Assignments + /api/practicum),
block-based form editor + new-form wizard + the whole block-form fill/review
layer (Assigned Forms, submissions, review), supervisor "Student Reports" +
"Forms Directory", their APIs (/api/reports, /api/templates, /api/practicum,
/api/storage, /api/branding, /api/objects, /api/forms), their tests
(report-*, template-*, connected-*, form-quality-*, linked-flow,
upload-policy, phase2), unused deps (xml-js, @dnd-kit/*), and
reference/sample-report (contains real personal data; owner purges git
history separately). Shared files trimmed (nav, ViewKeys, snapshot,
engine, command-schema, permissions, school-state, seed, mock-data,
selectors, notifications, dashboards, workspaces). Kept: evaluations,
journals, time clock, jszip (backup), docx/pdf libs (journal export).
Verified: typecheck 0, lint 0, unit 30/30, build 0, invitations 8/8,
integration, registration 14/14, stability 5/5, account-clock, pg
persistence — all PASS. Two pre-existing test bugs fixed on the way.

## PHASE B — Accounts and linking — MOSTLY DONE (code complete, endpoint tests pending) 🟡
Additive migration 20261226000000_phase_b_c_tables (no destructive change):
PortalSchool.joinCode (unique), PortalPasswordReset, PortalSupervisorCode,
PortalLinkRequest, PortalFormFile/Recipient/Return (Phase C tables ready).
Server src/server/links.ts: school join code (auto-created, never rotates),
supervisor personal codes (lazy creation, coordinator regenerate), link
requests (student join → supervisor accept/decline; capacity + revision
re-checks server-side), single-use password reset (24 h, invalidates
sessions), coordinator sign-up gate. APIs: /api/school-links (view+QR,
regenerate), /api/link-requests (join/accept/decline), /api/password-reset
(coordinator create, public confirm). Registration accepts the short school
code as well as the long token; coordinator role gated by
COORDINATOR_SIGNUP_CODE (disabled when unset). UI: login "Create account"
button + updated text; /register code entry + Student/Supervisor/
Coordinator choice; /reset page; student "Connect to supervisor" page
(unassigned students can reach it + Forms-safe gating); supervisor
"Student Requests" Accept/Decline page; coordinator "Who is with whom"
page (unassigned first, then supervisors with interns + hours);
coordinator links panel component (join code + QR + print + supervisor
codes) — component ready, NOT yet mounted in user-management.
Pending-supervisor one-tap approval already existed.
NOT DONE: mounting the links panel, supervisor code on profile page,
integration tests for the new B endpoints, school-year filter UI.

## PHASE C — Forms — NOT DONE ❌
Prisma tables + storage conventions exist in the migration. Upload/download
service, authorization-checked download route, coordinator/student/
supervisor pages: not built (step budget ran out). Build on
PortalFormFile/Recipient/Return via src/server/storage/object-store.ts
(putObject/getObject/deleteObject — never expose storage keys; stream
downloads through an authenticated route).

## PHASE D — Time and journals — SERVER RULES DONE ✅ / UI PARTIAL 🟡
- D1: journal hours already derive from completed sessions (journalHours,
  server-enforced; unit-tested hours consistency).
- D2: "fix my time" exists as requestTimeCorrection (student requests a
  clock-out change with a reason) + reviewTimeCorrection (supervisor
  approves/declines; hours change only after approval; history kept —
  unit-tested). Adding a missed session is supervisor addManualTimeLog.
- D3: students can no longer add or delete time logs through the API —
  authorizeCommand denies addManualTimeLog/deleteTimeLog for students with
  a plain-language message; clock in/out kept. Unit + integration suites
  pass.
- D4: scopedData now never delivers draft journals to supervisors or
  coordinators (server-side filter). Suites pass.
- UI part not reworked: journal form session list + "Fix my time" button
  wording not updated (correction request UI exists in time clock).

## PHASE E — End of internship and backup — PARTIAL 🟡
- E3: /api/backup (coordinator-only, rate limited) builds a ZIP with CSV +
  JSON of accounts/links/attendance/journals/evaluations and every uploaded
  form file from private storage; NEVER includes password hashes, sessions
  or tokens; >100 MB splits via ?part=files. Typechecked; dedicated test
  not written.
- E4: docs/SETUP.md documents pg_dump backup + restore.
- E1 (Active/Completed/Withdrawn lifecycle, read-only, Past interns) and
  E2 (school-year grouping/filter) — NOT DONE.

## FINAL — verification state at interruption
typecheck 0 · lint 0 · unit 30/30 · build 0 · integration, registration,
invitations, stability, account-clock, pg persistence all PASS on the
Phase A state; Phase B endpoints and the D-rule changes verified by unit +
integration suites (no dedicated B/D test file yet). The full 390 px
browser walkthrough (coordinator sign-up → … → backup) and screenshots are
NOT DONE — step budget ran out. Everything is committed and pushed.

## How to continue (follow-up message)
1. Mount CoordinatorLinks panel in user-management; supervisor code on
   profile; add tests for /api/school-links, /api/link-requests,
   /api/password-reset, /api/backup.
2. Build Phase C on the existing tables (service + routes + pages).
3. E1/E2 internship lifecycle + school-year filter; journal-form session
   list + Fix-my-time wording (D UI).
4. Full checks + 390 px browser walkthrough + screenshots + README/SETUP
   polish.
