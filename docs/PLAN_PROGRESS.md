# Plan Progress — fix/accounts-and-forms

Stack: Next.js 16 · React 19 · TypeScript · Prisma 6 · Supabase Postgres +
Storage · custom session auth (kept).

## PHASE 1 — Stability — DONE (commit 7cef311)

Transactional activation, syncAccounts prev-diff, revision polling,
email+IP lockout (DB-backed), capacity 30. All suites passed.

## PHASE A — Remove what we do not need — DONE

Tag before-report-removal pushed. Deleted: report builder, Report Format +
Report Center + exports, Word-template system, block-form editor + wizard +
fill/review layer, supervisor Student Reports + Forms Directory, their APIs
(/api/reports, /api/templates, /api/practicum, /api/storage, /api/branding,
/api/objects, /api/forms), their tests, and deps (xml-js, @dnd-kit/*).
reference/sample-report deleted (owner purges git history separately).
Kept: evaluations, journals, time clock, jszip (Phase E backup).
Verified: typecheck 0, lint 0, unit 30/30, build 0, invitations/integration/
registration/stability/account-clock/pg all PASS (two pre-existing test
bugs fixed: reportFormat assertions, addManualTimeLog note).

## PHASE B — Accounts and linking — CODE COMPLETE (endpoint tests pending)

Migration 20261226000000_phase_b_c_tables (additive): PortalSchool.joinCode,
PortalPasswordReset, PortalSupervisorCode, PortalLinkRequest, PortalFormFile/
Recipient/Return. Server src/server/links.ts: school join code (auto-created,
stable), supervisor codes (lazy + regenerate), link requests with capacity
re-checks, password reset (single-use, session-invalidating), coordinator
signup gate. APIs: /api/school-links, /api/link-requests,
/api/password-reset; registration accepts school code + coordinator role
gated by COORDINATOR_SIGNUP_CODE. UI: login Create account, /register code
entry + role choice, /reset page, student Connect page, supervisor Student
Requests (Accept/Decline), coordinator Who is with whom, coordinator links
panel component (mount in user-management pending). Students active
immediately; supervisors pending + one-tap approve (existed).

## PHASE C — Forms — see PHASE C section below
## PHASE D — Time and journals — see PHASE D section below
## PHASE E — End of internship and backup — see PHASE E section below
