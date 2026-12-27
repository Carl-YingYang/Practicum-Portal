# Action audit — every mutating button, per role and screen

Scope: every control that creates, saves, submits, sends, approves, rejects,
accepts, declines, deletes, archives, assigns, clocks in/out, uploads,
downloads, exports, copies a link, changes a password or signs out.
Navigation, tabs, search inputs and filters are listed only where they are
needed for context — they never get a modal (product rule 5).

The app is a single-route SPA: screens are Zustand view keys switched in
`src/components/portal/portal-app.tsx`; view keys per role live in
`src/lib/nav.ts`. Store mutations queue commands in
`src/client/portal-client.ts` (`queue`/`drain()`); `flushChanges()` awaits the
drain. Legend for "persistence": **HQ** = via store queue, **API** = direct
fetch, **local** = device only (export/copy/clipboard/URI).

Legend for "feedback today": what the user actually sees right now, before
this audit's fixes.

## Global (all roles, mounted by AppShell / layout)

| Screen | Button | Handler | Feedback today | Persists |
|---|---|---|---|---|
| Topbar profile menu | Sign out | `page-actions.tsx:213-219` → `logout` (`portal-client.ts:348-352`) | sonner `Signed out` on success — fires only after flush+POST, but no busy state while the flush runs; error = sonner toast | API after flush |
| Topbar profile menu | Testing scenarios / switch demo role | `page-actions.tsx:170-202` | busy state; sonner error only on failure | API |
| Topbar profile menu (test mode) | Reset test data | `page-actions.tsx:208-212` → ConfirmDialog `app-shell.tsx:182-190` | ConfirmDialog "Saving…"; sonner error on fail | API |
| Footer (desktop) | Reset test data | `app-shell.tsx:163-169` | same as above | API |
| Sync strip (when error) | Reconnect | `app-shell.tsx:130-135` | strip flips to "Connected · changes saved" | API |
| Notifications dropdown | Mark all read | `notifications-dropdown.tsx:210-218` | none — debounced 350ms POST, silent | API |
| Notifications dropdown | Sound checkbox / volume / Test sound | `notifications-dropdown.tsx:47` | none for the save itself | API (debounced) |
| Cmd+K palette | Sign out / Toggle theme | `command-palette.tsx:161-166, 149-160` | sonner `Signed out` / `Switched to … mode` | API / local |
| Sticky "On the clock" banner | Clock Out | `active-session-banner.tsx:127-136` | button label "Saving…" while `flushChanges` awaited; sonner `Clocked out` | HQ |
| Student dashboard | Clock in / Clock out | `editorial-dashboard.tsx:391-409` | sonner `Clocked in.` / `Clocked out. Attendance saved.` — **queue not awaited**, so the success toast can beat the save | HQ |

## Coordinator

| Screen | Button | Handler | Feedback today | Persists |
|---|---|---|---|---|
| Students list | Export menu: current view / per section / active / archived CSV | `students-list.tsx:221-307, 493-521` | sonner `CSV exported` / `Nothing to export` | local |
| Students list | Add Student | `students-list.tsx:532-535` | navigation only | — |
| Students list | Row menu → Reassign supervisor | opens `ReassignSupervisorSheet` | sheet Confirm button → sonner `{name} reassigned` (no flush await — toast can beat the save) | HQ |
| Students list | Row menu → Deactivate | ConfirmDialog `students-list.tsx:738-750` → `confirmDeactivate:465-472` | ConfirmDialog "Saving…"; sonner `{name} deactivated` right after the queue call (no flush await) | HQ |
| Students list | Bulk bar → Assign to supervisor | `students-list.tsx:711-736` | sheet, as above | HQ |
| Student form | Save Changes / Create Student | `student-form.tsx:184-336, 576-578` | `flushChanges` awaited; sonner `Student updated` / `Company added`; errors as sonner toasts + field highlighting | HQ |
| Student form | Clear supervisor | `student-form.tsx:545-559` | sonner info `Supervisor cleared` | local (draft) |
| Student form | Credentials dialog: Copy / Copy all / Done | `credentials-dialog.tsx:123-164` | sonner `Copied …`; Done → sonner `Student created` + navigate | local |
| Student detail | Generate PDF / Accreditation (PdfPreviewModal) | `student-detail.tsx:229-239` | modal Print/Download, sonner `PDF downloaded` | local |
| Student detail | Reassign | `student-detail.tsx:240-247` | sheet, as above | HQ |
| Supervisors list | Export CSV | `supervisors-list.tsx:125-166, 274-281` | sonner `Supervisors CSV exported` | local |
| Supervisor form | Save Changes / Create Supervisor | `supervisor-form.tsx:145-266, 414-416` | flush awaited; sonner `Supervisor updated` / `Company added` | HQ |
| Coordinator form | Save Changes / Create Coordinator | `coordinator-form.tsx:106-185, 291-293` | button "Saving…"; inline `role=alert`; sonner after flush | HQ |
| User management | Invite people → Copy link / Print QR / Copy registration link / Regenerate / Close / Reopen registration | `user-management.tsx:984-1121, 249-327` | busy labels; sonner toasts; inline `role=alert` for failures | API |
| User management | Export users CSV | `user-management.tsx:451-479, 742-749` | sonner `Export ready` | local |
| User management | Row **Approve** (pending) | `user-management.tsx:586-606` | sonner `Account approved` after flush; sonner error `Approval could not be saved.` | HQ |
| User management | Row **Reject** (pending) | `user-management.tsx:607-628` | sonner `Registration rejected` after flush; no confirmation first | HQ |
| User management | Row menu → Send/Resend invitation | `user-management.tsx:652-660, 302-327` | dialog "Generating…"; copy button sonner; inline inviteError | API |
| User management | Row menu → Reset access… | ConfirmDialog `user-management.tsx:957-968` → `confirmReset:437-450` | ConfirmDialog "Saving…", error paragraph on throw; success opens credentials dialog | HQ |
| User management | Row menu → Approve access | `user-management.tsx:671-690` | as Approve above | HQ |
| User management | Row menu → Enable / Disable account | ConfirmDialog `user-management.tsx:935-955` → `confirmStatusChange:415-436` | ConfirmDialog "Saving…"; sonner `{name}'s account was disabled/is now active` | HQ |
| Bulk create | Upload CSV / Template / Load sample | `bulk-create-users.tsx:370-417, 916-941` | sonner info/errors | local |
| Bulk create | **Create N Users** | `bulk-create-users.tsx:420-571, 1101-1109` | button "Creating…"; sonner `Created N users` + skipped info | HQ |
| Bulk create | Quick Add → Create User | `bulk-create-users.tsx:625-694, 1231-1234` | inline qaErrors; sonner `Student/Supervisor created` incl. temp password | HQ |
| Bulk create | Export credentials CSV | `bulk-create-users.tsx:697-721, 751-758` | sonner `Credentials exported` | local |
| Forms hub | New form (wizard) | `create-form-wizard.tsx:197-222` | flush awaited; inline step errors | HQ |
| Forms hub | Duplicate | `forms-hub.tsx:218-227, 1089` | Radix toast `Form duplicated` after flush | HQ |
| Forms hub | Publish / Revert to draft | `forms-hub.tsx:228-240, 1110-1216` | Radix toast after flush | HQ |
| Forms hub | Archive | ConfirmDialog `forms-hub.tsx:361-402, 1118-1122` | ConfirmDialog + Radix toast `Form archived` | HQ |
| Forms hub | Move to Trash | same ConfirmDialog → `deleteFormDocument` | ConfirmDialog + Radix toast | HQ |
| Forms hub | Restore draft / Delete permanently | `forms-hub.tsx:1032-1041` | Radix toasts; purge has ConfirmDialog | HQ |
| Forms hub | Assign to… (AssignFormModal) | `assign-form-modal.tsx:100-131, 266-275` | Radix toast `Form assigned`; inline error; flush awaited | HQ |
| Form editor | Publish / Unpublish / Archive | `form-editor.tsx:213-249, 330-374` | Publish+Archive have ConfirmDialog; Radix toasts | HQ |
| Form editor | Add block / move / duplicate / remove block | `form-editor.tsx:204-211, 780-817` | live status line (autosave) — correct, autosave must stay silent (rule 5) | HQ |
| Students & supervisors | Assign / Move → Save | `who-is-with-whom.tsx:101-122, 319-325` | button "Saving…"; sonner `{student} moved to {supervisor}` | HQ |
| All journals | Bulk **Approve (n)** | `all-journals-list.tsx:179-190, 305-313` | sonner `Approved n journals` after flush | HQ |
| All journals | Bulk **Reject (n)** | ConfirmDialog with reason `all-journals-list.tsx:192-209, 553-587` | ConfirmDialog; sonner errors | HQ |
| All journals | Export CSV | `all-journals-list.tsx:115-140, 236-243` | sonner | local |
| Journal / evaluation view | Download PDF (PdfPreviewModal) | `journal-view.tsx:65-69`, `evaluation-view.tsx:71-74` | modal; sonner | local |
| Timesheets (deferred screen) | Export index/per section/row CSV | `coordinator-timesheets.tsx:190-280, 379-438` | sonner | local |
| Time monitor | Export CSV / Export PDF (range dialog) | `coordinator-time-monitor.tsx:298-369` | sonner / modal | local |
| School settings | Save changes | `school-identity-settings.tsx:97-128, 765-767` | flush awaited; sonner `School identity saved`; inline errors | HQ |
| School settings | Reset to Practo default | AlertDialog `school-identity-settings.tsx:726-751` | sonner after flush | HQ |
| School settings | Logo/hero upload + remove | `school-identity-settings.tsx:140-182, 775-836` | button "Processing…"; sonner `Logo ready`/failed | local (draft) |
| Coordinator profile | Create handover link | `coordinator-profile.tsx:185-229` | button "Creating…"; inline `role=alert`; one-time URL shown | API |
| Coordinator profile | Copy link (handover) | `coordinator-profile.tsx:240-250` | sonner `Handover link copied` | local |

## Supervisor

| Screen | Button | Handler | Feedback today | Persists |
|---|---|---|---|---|
| Dashboard | Copy link / Print QR | `supervisor-dashboard.tsx:56-73` | sonner `Invite link copied` / none | local |
| Dashboard | Clock in/out | `editorial-dashboard.tsx:391-409` | as global — toast can beat the save | HQ |
| My interns | Export CSV / PDF | `interns-list.tsx:196-233, 378-410` | sonner / modal | local |
| Intern detail | Evaluate / Generate PDF / Review | `intern-detail.tsx:172-258` | navigation / modal | — / local |
| Intern detail (time tab) | Approve / Reject correction | `attendance-corrections.tsx:227-263` | sonner `Correction approved/rejected` after flush; inline error | HQ |
| Evaluation form | Save Draft | `evaluation-form.tsx:230-268, 574-576` | flush awaited; sonner `Draft saved`; autosave indicator | HQ |
| Evaluation form | Review → **Submit Evaluation** | AlertDialog `evaluation-form.tsx:583-691, 269-306` | flush awaited; sonner `Evaluation submitted` | HQ |
| Evaluation form | Cancel (dirty) | ConfirmDialog `evaluation-form.tsx:307-315, 694-707` | ConfirmDialog | local |
| Evaluation view | **Submit** (draft) | ConfirmDialog `evaluation-view.tsx:74-93, 387-395` | sonner `Evaluation submitted` (no flush await) | HQ |
| Evaluation view | Download PDF | `evaluation-view.tsx:307-310` | modal | local |
| Journal review | Request revision… (reason dialog) | `journal-review.tsx:109-130, 241-349` | flush awaited; inline errors; sonner `Revision requested` | HQ |
| Journal review | Approve (confirm dialog) | `journal-review.tsx:87-108, 249-293` | flush awaited; sonner `Journal approved` | HQ |
| Forms list | Download Word (blank) | `supervisor-forms-list.tsx:132-137` | browser download, no feedback | API |
| Form workspace | Clear responses | ConfirmDialog `supervisor-form-workspace.tsx:306-317, 382-386` | Radix toast `Responses cleared` | HQ |
| Form workspace | **Submit responses** | ConfirmDialog `supervisor-form-workspace.tsx:272-295, 633-643` | flush awaited; Radix toast `Form submitted` | HQ |
| Form workspace | Print / Export PDF / Retry save | `supervisor-form-workspace.tsx:359-406` | sonner / inline | local / HQ |
| Requests | **Accept** | `link-requests.tsx:40-58, 93-100` | button "Saving…"; sonner success/error | API |
| Requests | **Decline** | `link-requests.tsx:101-109` | as Accept; **no confirmation first** | API |
| Profile | Update password | `change-password-card.tsx:20-58, 126-129` | button "Saving password…"; sonner `Password updated`; inline errors | API |
| Profile | Sign out | `supervisor-profile.tsx:97-107` | sonner `Signed out` | API |

## Student

| Screen | Button | Handler | Feedback today | Persists |
|---|---|---|---|---|
| Dashboard | Clock in / Clock out | `editorial-dashboard.tsx:391-409` | toast can beat the save | HQ |
| Time clock | **Clock In** / **Clock Out** | `time-clock-view.tsx:148-181, 529-549` | button "Saving…"; sonner `Clocked in/out`; inline saveError | HQ |
| Time clock | Delete session (trash icon) | ConfirmDialog `time-clock-view.tsx:182-191, 710-729` | ConfirmDialog "Saving…"; sonner `Session deleted` | HQ |
| Time clock | Quick CSV / Generate Timesheet | `time-clock-view.tsx:302-360` | sonner / launcher | local |
| Time clock | Request correction (AttendanceCorrections) | `attendance-corrections.tsx:62-80, 93-169` | button "Saving request…"/"Awaiting supervisor review"; sonner; inline error | HQ |
| Timesheet grid (JibbleTimesheetGrid) | Add entry (dialog Save) / delete session / Export .xlsx | `jibble-timesheet-grid.tsx:180-219, 246, 503-725` | dialog; sonner sparse; export silent | HQ / local |
| Journals | New Journal / Continue editing | `journals-list.tsx:100-125` | navigation | — |
| Journal editor | Save Draft | `journal-form.tsx:87-100, 351-358` | button "Saving…"; sonner `Draft saved to server`; autosave footer + Retry saving | HQ |
| Journal editor | **Submit for Approval** | ConfirmDialog `journal-form.tsx:101-115, 359-395` | sonner `Journal submitted for review`; flush via draft save | HQ |
| Journal editor | Word download | `journal-form.tsx:155-171` | button "Preparing…"; sonner error only | local |
| Journal detail | Submit for Approval | ConfirmDialog `journal-detail.tsx:71-83, 219-398` | sonner `Journal submitted for approval` | HQ |
| Journal detail | Word / Download PDF / Print / Share | `journal-detail.tsx:84-209, 224-249` | buttons "Generating…"; sonner toasts | local |
| Evaluations | View | `evaluations-list.tsx:99-109` | navigation | — |
| Evaluation view | Download PDF / Print | `evaluation-view.tsx:79-95` | modal / sonner | local |
| Forms | Start / Continue / Revise & Resubmit / View | `student-forms.tsx:392-404, 489-500` | navigation | — |
| Form workspace | Clear responses | ConfirmDialog `student-form-workspace.tsx:259-270, 498-505` | Radix toast `Responses cleared` | HQ |
| Form workspace | **Submit responses** | ConfirmDialog `student-form-workspace.tsx:225-248, 506-516` | flush awaited; Radix toast `Form submitted` | HQ |
| Connect | **Send request** | `student-connect.tsx:52-76, 106-128` | button "Sending…"; sonner success; inline `role=alert` | API |
| Profile | Update password | `change-password-card.tsx` | as supervisor | API |
| Profile | Sign out | `student-profile.tsx:137-145` | sonner `Signed out` | API |

## Auth screens (public)

| Screen | Button | Handler | Feedback today | Persists |
|---|---|---|---|---|
| `/` Sign in | Sign in | `auth/login-screen.tsx:66-87, 417-424` | button "Signing in…"; inline `role=alert` | API |
| `/` Invitation | Verify invitation / Create my account | `auth/login-screen.tsx:97-139, 270-351` | busy labels; inline errors | API |
| `/register` | Send my join request / Create workspace / Submit | `auth/registration-screen.tsx:200-291, 337-407, 515-523, 793-799` | busy labels; inline errors; success screens | API |
| `/reset` | Save new password | `app/reset/page.tsx:24-51, 123-130` | button "Saving…"; inline error; success card | API |
| First-login gate | Update password & continue | `auth/first-login-password.tsx:59-94, 233-250` | button "Updating password…"; checklist; sonner on success | API |

## Known feedback gaps this audit must fix

1. Success toasts that beat the save: dashboard clock in/out, students-list
   deactivate, reassign sheet, evaluation-view submit (no `flushChanges`
   await before the toast).
2. No feedback at all: notifications "Mark all read", supervisor forms-list
   Word download, timesheet-grid export, QR prints.
3. Destructive actions without confirmation first: user-management Reject,
   supervisor Requests Decline, school settings Remove logo/hero.
4. Error surfacing for queued actions relies on `drain()`'s single global
   toast + sync strip; the user is not told what to do next inside the
   context of the action they pressed.
5. Duplicate success paths: two toast stacks (sonner + Radix) mean a screen
   can show feedback from either; success must come from exactly one place.
