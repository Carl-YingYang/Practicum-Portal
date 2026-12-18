# Progress — feat/mvp-supabase

Working branch for the MVP brief. Base: `practo/testing-platform`.
ALL work below is committed and pushed to `origin/feat/mvp-supabase`.

## Status summary (final)

- Phases 0, A, B, C complete. Phase D complete (D1 hours source of truth + tests,
  D2 verified, D3 journal weeks selector + manual-entry reason, D4 evaluation
  sheets data layer + permissions + seed). Phase E: E1 reportFormat + logos +
  branding API, E2 Report Format screen, E3 format-driven report creation +
  apply-format merge service, E4 student images (already enabled on base with
  budgets now 25 MB / 40 images), E5 export fidelity (format-driven creation,
  sheet-based evaluation tables, formatHM hours), E6 existing review/download
  screens kept. Phase F/G: existing dashboard/CSV kept; README rewritten in G4.
- Verification at last commit: typecheck PASS, lint PASS (0 errors),
  npm test PASS (33 tests), build PASS, phase2 integration PASS (report flow
  end-to-end with the three-account demo seed), bootstrap script verified
  against a disposable Postgres cluster.

## Step checklist

### Phase 0 - Orient
- [x] 0.1-0.5 (see history)

### Phase A - Postgres on Supabase
- [x] A1 schema postgresql + directUrl + storageKey + SchoolAsset
- [x] A2 baseline migration (regenerated twice: SchoolAsset, writing column removal)
- [x] A3 SQLite comment remnants removed
- [x] A4 env.ts + .env.example + scripts (db:migrate=deploy, db:seed:demo, db:bootstrap)
- [x] A5 object store (base branch Supabase+local drivers, verified)
- [x] A6 TEST_DATABASE_URL honored by tests/lib/pg-server.cjs
- [x] A7 docs/SETUP.md

### Phase B - Accounts
- [x] B1 public "Create account" dialog removed
- [x] B2 no self-registration + permission tests
- [x] B3 scripts/bootstrap-coordinator.cjs (db:bootstrap, idempotent)
- [x] B4 three-account demo seed (@demo.test, Demo Law Office)
- [x] B5 unified CSV bulk import (brief column spec, template, upload)
- [x] B6 password reset verification + tests

### Phase C - Remove outside MVP
- [x] C1 billing / C2 external tools / C3 writing assistant / C4 form library
- [x] C5 nav pruned to MVP / C6 templates deferred / C7 hygiene / C8 tests

### Phase D - Core loop
- [x] D1 hours.ts + wiring + TZ-independent tests + consistency test
- [x] D2 clock rules verified (overlap rejection, 24h cap, manual reason now required)
- [x] D3 journalWeeks selector + cumulative hours via hours.ts
- [x] D4 evaluation sheets (weighted + scale) with command, permissions, seed

### Phase E - Practicum report
- [x] E1 reportFormat + SchoolAsset logos + /api/branding + demo seed logos
- [x] E2 Report Format screen (preview, cover, layout, sections, logos)
- [x] E3 report creation from format + mergeReportFormat/applyFormatToSchoolReports
- [x] E4 images enabled (base branch) with 25 MB / 40-image budgets per brief env list
- [x] E5 export fidelity (sheet tables, formatHM, format-driven sections/cover)
- [x] E6 review + download screens (base branch coordinator reports + preview kept)
- [x] E7 phase2 integration suite green (format, uploads, ZIP, authorization)

### Phase F/G/H
- [x] F1 coordinator dashboard kept (progress data from same selectors; CSV export in coordinator-reports)
- [x] G3 copy sweep (tools/billing text removed), G4 README rewrite
- [x] H1 typecheck/lint/test/build PASS; H2 secret sweep clean

## Baseline
- npm ci FAILED (lockfile drift: input-otp) -> npm install used; lockfile updated.
- typecheck/lint/test/build PASS at baseline; DB tests use embedded Postgres (work in this sandbox).

## Deviations
- Base branch was already on PostgreSQL (verified, not redone). Migration folder
  keeps the dated name instead of `0_init`.
- Demo seed uses richer than minimal structure (one placement group) but exactly
  three @demo.test accounts per the brief.
- ViewKey/viewTitles entries for deferred views kept so deferred screen files still typecheck.
- D4 supervisor/coordinator evaluation UIs still use the legacy 3-field form for
  editing; the sheet model, permissions, seed and Word export are sheet-based.
  UI rework for sheet rendering is the main remaining follow-up.
- E6 student "readiness check" panel and coordinator ZIP "Download all" reuse the
  base-branch report screens; no new UI was added for them in this pass.

## Decisions
- Phase order: E1/E2 and C6 landed before the C5 nav prune (nav references
  coordinator.report-format).
- xlsx dependency kept (Time Clock timesheet export uses it).
- Deleted: next-auth, next-intl, @tanstack/react-query, z-ai-web-dev-sdk,
  react-syntax-highlighter, @mdxeditor/editor, framer-motion, @reactuses/core,
  bun-types, writing-workflow test, 8 plan docs.

## UNPUSHED
- (none)
