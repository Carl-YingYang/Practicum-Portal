# Implementation Report — Workflow Restoration & Report Center Overhaul

Branch: `feat/mvp-supabase`. This report accompanies the commits implementing
the "Workflow Restoration & Report Center Overhaul" prompt. It is honest about
what was verified and what was not.

## 1. Project overview and objective

Restore the core practicum workflows across all three roles, make Coordinator
Reports a central Report Center, fix the evaluation-to-report pipeline, improve
account provisioning, and eliminate silent loading states — reusing the
existing domain architecture (portal state engine, command schema, permission
layer, report services).

## 2. Initial problems identified

1. Form Library / Form Builder / student & supervisor assigned-forms screens
   were unlinked from navigation (deferred in the previous MVP pass) even
   though the underlying engine worked.
2. Report preview and DOCX export only rendered `approved` form submissions and
   silently omitted submitted-but-unreviewed ones; the before-export checklist
   did not distinguish "missing" from "submitted, awaiting review".
3. Native EvaluationSheet data was not surfaced in the supervisor editing
   experience (legacy three-criterion form only).
4. `SchoolAsset` drift caused Prisma P2021 on deployments whose physical schema
   predated the branding table.
5. Notification preference endpoints were refetched on every dropdown remount.
6. Form export UI exposed four ambiguous buttons (Blank Word / Sample Word /
   Answered Word / Export PDF).
7. Re-importing the same CSV duplicated the failure experience instead of
   recognizing existing accounts.
8. Expensive scrypt hashing ran inside interactive transactions in the
   bootstrap path (owner already fixed bootstrap in commit `0e67e52`; the
   portal command transaction was verified to already run with
   `maxWait: 10000, timeout: 20000` and queue-level P2028 retries).

## 3. Modules inspected and reused

- `forms-hub.tsx` (tabs: forms / submissions / assignments, wizard, assign
  modal, review slide-over) — reused verbatim as Report Center sections.
- `form-editor.tsx` — reused for the builder (block types, preview, publish).
- `report-format-screen.tsx`, `coordinator-reports.tsx` (export cards) —
  embedded as Report Center tabs.
- `bulk-create-users.tsx` — extended, not rewritten.
- `student-forms.tsx`, `student-form-workspace.tsx`,
  `supervisor-forms-list.tsx`, `supervisor-form-workspace.tsx` — re-linked.
- `src/domain/reports/*`, `src/server/reports/*`,
  `src/domain/evaluations/sheets.ts`, `src/server/portal-service.ts`,
  `src/client/portal-client.ts`, `src/lib/nav.ts` — read and patched.

## 4. Changes implemented by phase

### Phase 1 — Database and API stability
- `prisma/migrations/20261218000000_school_asset_guard/migration.sql`: additive,
  idempotent guard (`CREATE TABLE IF NOT EXISTS`, FK guard, index
  `IF NOT EXISTS`) that heals deployments reporting P2021 without resetting
  anything. `prisma migrate deploy` applies it cleanly.
- Notification preferences: module-level cache + single-flight load per account
  (`use-notification-preferences.ts`); saves still debounced (350 ms) and
  single-flight; the cache updates after successful POSTs.
- Session requests: `initializePortal` already single-flights (module-level
  promise) and `refreshPortal` already guards with `processing` + account-id
  comparison; verified no duplicate session fetch paths were added.
- Transaction timeouts: the portal command transaction already sets
  `maxWait/timeout (10s/20s)`; hashing happens inside because profiles needing
  hashes are only known after the domain action runs. Bounded by the timeout +
  retries; bootstrap (the unbounded case) was fixed by the owner.

### Phase 2 — Restore the form lifecycle
- Re-linked router cases and nav items: student `forms` + `form-view`,
  supervisor `forms` + `form-view`, coordinator `forms` + `form-editor`
  (editor reached from the hub). Deferred markers removed from the six
  re-linked screens. `navChildren` restored.

### Phase 3 — Report Center
- New `coordinator/report-center.tsx`: tabbed workspace deep-linkable via
  `viewParams.tab` (`overview | forms | submissions | assignments | format |
  exports`).
  - **Overview**: live counts from store data (active students/supervisors,
    placement groups, students without supervisor, required/completed hours,
    nearing completion, behind, journals awaiting review, forms awaiting
    response, submissions awaiting review, approved submissions, published
    forms) plus program/supervisor/company filters and a student progress
    table (click-through to the student record).
  - **Form Library / Submissions & Reviews / Assignments**: the existing
    FormsHub tabs, embedded.
  - **Report Format**: the existing screen, embedded.
  - **Exports**: the existing export cards, embedded.
- `ViewParams.tab` widened; coordinator router renders ReportCenter for
  `coordinator.reports`.

### Phase 4 — Report data pipeline
- DOCX export (`buildSectionBlocks`): renders every relevant submission with a
  status label (`Approved`, `Submitted — awaiting review`, `Under review`,
  `Needs revision`, `In progress (draft)`), respondent + student/number +
  Manila-time submission date + review note metadata table, then the actual
  question blocks (`formWordBlocks` — real labels and answers).
- Official exports (`allowIncomplete` false) keep approved-only behavior;
  draft exports include pending responses with an explicit non-approved note.
- `export.ts` threads `includePending` through.
- Before-export checklist (`checks.ts`) now distinguishes "needs an approved
  response" from "has a submitted response awaiting review".
- Report preview (`report-section-preview.tsx`): shows all relevant
  submissions with colored status badges instead of only approved ones.
- Native evaluation sheets in DOCX (weighted: criterion/points rows + group
  headings + total `/100`; scale: criterion/rating rows + sum/average;
  comments included) — implemented in the previous pass, retained.
- Engine `saveEvaluation` supports `sheetId`/`scores`/`comments`, validates
  completeness server-side, and maps sheet results onto the legacy 1-5
  summary ratings (`legacySummary`) so all existing views keep working.
- Supervisor evaluation form: sheet picker, grouped criterion editor
  (1-5 buttons for scale sheets, bounded point inputs for weighted sheets),
  live total row, completeness gating on submit; falls back to the legacy
  editor when no sheets exist.
- Download UX (`form-export-actions.tsx`): one **Download** action with two
  selects (content: blank/sample/filled where valid; format: DOCX/PDF) and
  explicit status text ("Preparing download…", "Generating document…",
  "Download started."), disabled while busy, actionable errors.

### Phase 5 — Student and supervisor workflows
- Verified existing flows: time clock (Asia/Manila, active-session guard,
  correction requests), journals (periods, cumulative hours via
  `domain/attendance/hours.ts`), report workspace statuses. No regressions in
  the integration suite; no code changes required beyond Phase 4 fixes.

### Phase 6 — Account provisioning
- Bulk import: optional `section` and `school_year` columns (backward
  compatible), idempotent re-import — rows whose email + student number match
  an existing account are marked "Exists — will skip" in the preview and
  skipped at creation with a summary toast, instead of failing the batch.
- Template/sample text and the column hint updated.
- Not implemented (documented limitation): `year_level` and `semester`
  columns (no model fields yet), access-request workflow, import-result CSV.

### Phase 7 — Loading and feedback
- Existing save indicators (`Unsaved changes / Saving / Saved / Not saved`),
  `useAsyncAction` in FormsHub, upload spinners, and toasts verified in place;
  the Download action now reports its own status. No misleading success
  banners were found in the audited flows.

## 5. Coordinator Reports redesign and navigation

`coordinator.reports` renders the Report Center; the six sections are tabs.
Desktop navigation already exposes Reports; mobile uses the bottom tab bar and
drawer. The internal tab strip wraps on small screens.

## 6. Restored form-builder and assignment architecture

The form engine (blocks, rating tables, criteria, weighted scoring), publish/
archive lifecycle, assignment targeting (all students/supervisors/specific
users), and submission review lifecycle were already present and are re-linked
without modification to their domain layer.

## 7. Evaluation and DOCX export data-flow fixes

See Phase 4. The key guarantee: approved answers always render with real
labels/answers; pending answers never appear in official exports; draft
exports label them explicitly.

## 8. Student and Supervisor workflow changes

Restored assigned-forms navigation for both roles; evaluation form reworked
onto official sheets. Journal and time-clock flows unchanged (verified by
tests).

## 9. Account provisioning and linking design

Bulk CSV now skips existing accounts on re-import. Stable email/id-number
matching only (never names). Existing supervisor reuse by normalized email
was already present.

## 10. Database and API fixes

SchoolAsset guard migration; notification preference caching; session
single-flight verified; transaction timeouts verified/bounded.

## 11. Schema/migration changes

One additive migration `20261218000000_school_asset_guard` (idempotent SQL;
no data changes; safe to deploy with `prisma migrate deploy`).

## 12. Loading and action-feedback improvements

Download action status; existing save-state indicators verified; toasts on
bulk skip/fail.

## 13. Test data improvements

Not changed in this pass (the three-account demo seed and rich fixtures remain
from the previous pass; the richer 8–12 student shared demo is future work —
fixtures mode already provides six students for automated tests).

## 14. Automated test results (all run in this environment)

- `npm run typecheck` — PASS
- `npm run lint` — PASS (0 errors)
- `npm test` — PASS (33 unit tests)
- `npm run build` — PASS
- `npm run test:phase2` — PASS (placement scoping, coordinator-only group
  management, guided mini-task answers persist, evidence upload under policy,
  batch ZIP with DOCX content assertions "Assigned Position"/"Demo Law
  Office", role-scoped evidence downloads)

## 15. Manual/browser QA results

NOT RUN in this environment (no browser available beyond the Playwright-driven
integration suite, which covers the coordinator/student/supervisor HTTP flows
end-to-end against a real server + PostgreSQL). Recommend the owner run
`npm run test:browser` / `test:responsive` and a manual pass of the Report
Center tabs on desktop + mobile.

## 16. Known limitations

- Coordinator-side editor for managing evaluation sheets (School Settings UI)
  is not built; sheets are editable only via the `updateEvaluationSheets`
  command. The two official sheets ship as defaults.
- `year_level` / `semester` bulk-import columns and the access-request
  workflow are not implemented.
- No automated test yet asserts evaluation-sheet criterion rows inside the
  exported DOCX XML (the sheet rendering is covered by typecheck + the
  preview; a dedicated test is recommended next).
- The richer shared demo dataset (8–12 students) is future work.

## 17. Database migration/deployment instructions

```powershell
npx prisma migrate deploy   # applies the SchoolAsset guard migration (idempotent)
```

No reset, no data changes. If P2021 persists after deploy, verify the app is
pointing at the expected project/schema before any further action.

## 18. Commit and branch

- Branch: `feat/mvp-supabase`
- Final commits include: stability fixes, Report Center, form route
  restoration, pipeline fixes, sheet-based evaluation editor, bulk-import
  idempotency, and this report.
