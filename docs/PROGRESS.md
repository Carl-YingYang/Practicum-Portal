# Progress — feat/mvp-supabase

Working branch for the MVP brief. Base: `practo/testing-platform`.

## Step checklist

### Phase 0 - Orient
- [x] 0.1 fetch/switch base/create+push `feat/mvp-supabase`
- [x] 0.2 read core files (package.json, schema, server, reports, domain, nav, portal-app, routes, scripts, tests, .env.example, .gitignore)
- [x] 0.3 verify already-done work via grep
- [x] 0.4 baseline npm install + typecheck/lint/test/build
- [x] 0.5 create docs/PROGRESS.md

### Phase A - Postgres on Supabase
- [x] A1 schema postgresql + directUrl + ReportAsset.storageKey + SchoolAsset
- [x] A2 baseline migration present; regenerated with SchoolAsset (will regen after C3)
- [x] A3 stale SQLite comments removed; singleton + transaction options verified
- [x] A4 env.ts, .env.example, package.json scripts (db:migrate=deploy, db:seed:demo)
- [x] A5 object store verified on base branch (Supabase + local drivers, signed URLs)
- [x] A6 TEST_DATABASE_URL honored by tests/lib/pg-server.cjs
- [x] A7 docs/SETUP.md

### Phase B - Accounts
- [x] B1 remove public "Create account" dialog
- [x] B2 no self-registration; permission tests
- [x] B3 bootstrap coordinator script (db:bootstrap)
- [x] B4 demo seed accounts coordinator/supervisor/student @demo.test
- [x] B5 one bulk flow (CSV paste/upload)
- [x] B6 password reset + forced change verification

### Phase C - Remove outside MVP
- [x] C1 billing/subscription removal
- [x] C2 external tools removal
- [x] C3 writing assistant removal
- [x] C4 unlink form library
- [x] C5 prune navigation to MVP
- [x] C6 templates/assignments unlink (deferred)
- [x] C7 repo hygiene
- [x] C8 tests cleanup

### Phase D - Core loop
- [ ] D1 src/domain/attendance/hours.ts + wiring + tests
- [ ] D2 time clock rules verification
- [ ] D3 journal weeks selector + cumulative hours
- [ ] D4 evaluation sheets (weighted + scale) + command + UI

### Phase E - Practicum report
- [ ] E1 reportFormat in school state + command + logos
- [ ] E2 coordinator Report Format screen
- [ ] E3 report creation from format + apply-format merge
- [ ] E4 student images enabled with limits
- [ ] E5 DOCX export fidelity
- [ ] E6 review + download screens
- [ ] E7 tests (merge, upload, DOCX, permissions, object keys)

### Phase F - Coordinator dashboard
- [ ] F1 progress table + filters + CSV + mobile cards

### Phase G - Polish + docs
- [ ] G1 responsive pass
- [ ] G2 states (loading/empty/error)
- [ ] G3 copy cleanup
- [ ] G4 docs (README, SETUP, DEFERRED, PROGRESS)

### Phase H - Final verification
- [ ] H1 all commands PASS/FAIL/NOT RUN
- [ ] H2 security sweep
- [ ] H3 final report

## Baseline

- `npm ci` FAILED: package-lock.json out of sync with package.json (`input-otp@1.4.2` vs locked `1.5.0`). Used `npm install` (updates lockfile, to be committed).
- `npm run typecheck` PASS
- `npm run lint` PASS (0 errors, 22 warnings — pre-existing)
- `npm test` PASS (21 tests, non-DB)
- `npm run build` — see below
- Tests that need a database: `test:pg`, `test:integration`, plus `tests/*integration/browser` scripts; they use the `embedded-postgres` dev dependency via `npm run db:local`.

## Deviations

- Brief assumes SQLite on the base branch; the base branch `practo/testing-platform` already contains the PostgreSQL migration (schema provider postgresql, directUrl, storageKey columns, baseline migration `20261210000000_postgres_baseline`, object store with Supabase + local drivers, setup script with env validation). Verified per step instead of redoing.
- A2: baseline migration folder keeps its dated name `20261210000000_postgres_baseline` instead of `0_init` (already applied naming on the base branch; regenerated in place for SchoolAsset).
- A1: `ReportAsset.storageKey` is a required column (base branch went further than the brief's nullable spec); bytes fallback columns are absent by design — the object store has a local-folder driver instead.
- B4: `src/lib/mock-data.ts` is kept — it seeds the engine store template state used by domain actions and tests; the demo DATABASE seed now creates exactly the three @demo.test accounts with the Demo Law Office scenario (time logs Mon-Fri for 5 weeks, 4 journals: 3 approved + 1 submitted + 1 draft, 1 submitted evaluation, a report with Acknowledgments/Introduction/Company Overview filled and 3 demo images).
- B5: the quick-add single-user form is kept alongside CSV paste/upload (matches the MVP contract "one-by-one or CSV paste"); the xlsx-based sheet was deleted.

## Decisions

- Phase order: E1/E2 (report format data + screen) and C6 templates unlink landed before the C5 nav prune, because the pruned coordinator navigation references `coordinator.report-format`.
- C4/C5: ViewKey and viewTitles entries for unlinked views are kept as metadata so deferred screen files still typecheck; navigation and router entries are removed.
- C7: `xlsx` stays — the kept Time Clock screen's timesheet grid exports CSV/xlsx; candidates with zero imports were removed (next-auth, next-intl, @tanstack/react-query, z-ai-web-dev-sdk, react-syntax-highlighter, @mdxeditor/editor, framer-motion, @reactuses/core, bun-types).
- C8: `tests/writing-workflow.cjs` deleted with the writing assistant; template server tests stay because template server code is retained for data compatibility.

## UNPUSHED

- (none)
