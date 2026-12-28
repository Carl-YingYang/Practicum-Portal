# WORDING.md — plain-language string changes

Everything below replaces developer words with the same simple words a
student, supervisor or coordinator would use. The bottom bar, the side
menu, the drawer ("More") and the page titles now use one name per
screen.

## Screen names (Part 4 + Part 5)

| Where | Before | After |
| --- | --- | --- |
| All roles, side menu + bottom bar | Dashboard | Home |
| Supervisor, bottom bar | Queue | Journals |
| Supervisor, side menu + page title | Journal Approvals | Journals |
| Coordinator, bottom bar | Users | Accounts |
| Coordinator, page title | Account Directory | Accounts |
| Coordinator, page title | Intern Timesheets | Timesheets |
| Student, page title | My Forms | Forms |
| Student, new-journal page title | Drafting Room | New Journal |
| Coordinator, forms page title | Forms & Reviews | Forms |
| Coordinator, breadcrumb on Accounts | User Management | Accounts |

## Everyday words (Part 5)

| Where | Before | After |
| --- | --- | --- |
| Supervisor + coordinator dashboards stat | Cohort hours | Total student hours |
| Form answering screens (student + supervisor) | Submit responses | Send my answers |
| Form editor, stat label | Blocks | Questions |
| Form editor, toast | Block added | Question added |
| Form editor, empty hints | Add at least one block first. / No blocks yet… / Start by inserting a block above. | Add at least one question first. / No questions yet… / Start by adding a question. |
| Form editor, buttons | Add block at end / Move block up / Move block down / Duplicate block / Remove block | Add a question at the end / Move question up / Move question down / Duplicate question / Remove question |
| Form editor, side card | Block types | Question types |
| Form preview modal | 3 blocks | 3 questions |
| Profile menu (demo mode only) | Prototype: switch demo role | Switch demo role |
| Dashboard sidebar note | Local prototype. Changes are saved in this browser. Use the profile menu to explore another demo role. | Your changes are saved automatically. (+ "Use the profile menu to try another demo role." only in demo mode) |

## Removed and gated strings

| Where | Before | Now |
| --- | --- | --- |
| Desktop footer (every coordinator, always) | Connected test platform | Removed. The footer only shows "Reset test data", and only in demo mode. |
| Supervisor invite card + coordinator Accounts page | localhost / APP_ORIGIN warning (whenever the invite link pointed at localhost) | Same warning, but only in development builds. Schools on a real address never see it. |
| Login screen | Demo logins | Unchanged behaviour, already gated: demo buttons appear only when demo mode is on (server sends no demo accounts otherwise). |
| Coordinator dashboard queue item | Provision access and reset temporary credentials. | Card replaced in Part 3 by the "Approve new accounts" task (simple words, live count). |

## Tests updated with the words

- `tests/browser-smoke.cjs` — waits for the "Accounts" heading (was
  "Account Directory").
- `tests/batch2-walkthrough.cjs` — waits for "Send my answers" (was
  "Submit responses").
- `tests/responsive-check.cjs` — walks every screen and asserts the
  role and the page title from the same source (`src/lib/nav.ts`), so
  future renames fail loudly there too.
