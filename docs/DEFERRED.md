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
| Word-template upload/versions/assignment UI (`coordinator/templates`, `src/server/templates` assignment flows) | Replaced by the in-app "Report Format" (Phase E). Server tables and helpers remain for data compat; see PROGRESS.md. |

Do not re-link any of these without reinstating their command schemas,
permission rules and tests together.
