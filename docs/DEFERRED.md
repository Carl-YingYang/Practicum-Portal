# Deferred modules

These modules stay in the repository but are not reachable in the MVP: the
navigation and router entries that linked them were removed. They are kept so
the engine code they exercise still typechecks and the features can return
without a rewrite.

| Module | Why it is deferred |
| --- | --- |
| `coordinator/forms-hub.tsx`, `coordinator/form-editor.tsx` | The general Form Library/builder is outside the MVP contract; evaluation sheets (Phase D) cover the official school forms. |
| `student/student-forms.tsx`, `student/student-form-workspace.tsx` | Students answer requirements through their practicum report and evaluations in the MVP. |
| `supervisor/supervisor-forms-list.tsx`, `supervisor/supervisor-form-workspace.tsx` | Supervisors evaluate through the Evaluation screens and journal approvals in the MVP. |
| `templates/template-workspace.tsx` and its editors | Word-template upload/versions/assignment UI replaced by the in-app "Report Format" (Phase E). Server tables and helpers remain for data compat; see PROGRESS.md. |

| `student/student-reports.tsx`, `supervisor/supervisor-reports.tsx` | Standalone "Reports & PDFs" screens are superseded by My Practicum Report and the coordinator Reports review. |
| `coordinator/practicum-workspace.tsx`, `coordinator/coordinator-timesheets.tsx` | The Practicum hub and standalone timesheets merged into the coordinator dashboard drill-down. |
| `shared/accreditation-document.tsx`, `shared/jibble-timesheet-grid.tsx`, `shared/centralized-timesheet-*.tsx`, `shared/time-log-report-*.tsx`, `shared/editorial-dashboard.tsx` | Retained only where still referenced; not part of the MVP surface going forward. |

Do not re-link any of these without reinstating their command schemas,
permission rules and tests together.
