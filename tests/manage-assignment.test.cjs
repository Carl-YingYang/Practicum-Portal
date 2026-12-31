const { test } = require("node:test");
const assert = require("node:assert/strict");
const storage = new Map();
global.localStorage = {
  getItem: (k) => storage.get(k) ?? null,
  setItem: (k, v) => storage.set(k, v),
  removeItem: (k) => storage.delete(k),
};
const { load } = require("./load-ts.cjs");
const { createPortalStore } = load("src/domain/portal/engine.ts");
const { snapshot } = load("src/domain/portal/snapshot.ts");
const { authorizeCommand, commandSchema, scopedData } = load(
  "src/server/permissions.ts",
);
const { HttpError } = load("src/server/security.ts");
const { accountUsers } = load("src/lib/prototype.ts");

const store = createPortalStore();
const state = () => store.getState();
const users = () => accountUsers(snapshot(state()));
const userBy = (pred) => users().find(pred);

function command(action, args) {
  const parsed = commandSchema.safeParse({
    action,
    args,
    ids: Array.from({ length: 8 }, () => "11111111-1111-4111-8111-111111111111"),
    requestId: "22222222-2222-4222-8222-222222222222",
  });
  assert.equal(
    parsed.success,
    true,
    `${action} arguments must pass the schema: ${JSON.stringify(
      parsed.success ? "" : parsed.error.issues,
    )}`,
  );
  return parsed.data;
}

// ---------------------------------------------------------------------
// Engine behaviour
// ---------------------------------------------------------------------

test("setFormAudience assigns exactly the groups shown", () => {
  state().login("coordinator");
  const form = state().formDocuments.find((f) => f.status === "published");
  const student = userBy((u) => u.role === "student");
  const supervisor = userBy((u) => u.role === "supervisor");
  store.setState({ formAssignments: [] });

  state().setFormAudience({
    formId: form.id,
    dueDate: "2026-03-01",
    students: "all",
    supervisors: { userIds: [supervisor.id] },
  });
  const rows = state().formAssignments.filter((a) => a.formId === form.id);
  assert.deepEqual(
    rows.map((r) => r.target).sort(),
    ["all_students", "specific_users"],
  );
  assert.equal(
    rows.find((r) => r.target === "specific_users").targetUserIds[0],
    supervisor.id,
  );
  assert.ok(rows.every((r) => r.dueDate === "2026-03-01"));

  // Trim the selection to nobody and clear the date — rows update in place.
  state().setFormAudience({
    formId: form.id,
    dueDate: null,
    students: { userIds: [student.id] },
    supervisors: "none",
  });
  const after = state().formAssignments.filter((a) => a.formId === form.id);
  assert.deepEqual(
    after.map((r) => r.target),
    ["specific_users"],
  );
  assert.deepEqual(after[0].targetUserIds, [student.id]);
  assert.equal(after[0].dueDate, null, "due date must clear");
});

test("removing everyone unassigns the form; report assignments survive", () => {
  state().login("coordinator");
  const form = state().formDocuments.find((f) => f.status === "published");
  store.setState({ formAssignments: [] });
  state().setFormAudience({
    formId: form.id,
    students: "all",
    supervisors: "none",
  });
  // A report requirement is added outside the dialog; it must never be
  // touched by an audience save.
  store.setState({
    formAssignments: [
      ...state().formAssignments,
      {
        id: "a-report-x",
        formId: form.id,
        reportId: "r-9",
        target: "specific_users",
        targetUserIds: [],
        dueDate: null,
        createdBy: "u-coord-c1",
        createdAt: new Date().toISOString(),
      },
    ],
  });
  state().setFormAudience({
    formId: form.id,
    students: "none",
    supervisors: "none",
  });
  const left = state().formAssignments.filter((a) => a.formId === form.id);
  assert.deepEqual(
    left.map((r) => r.reportId),
    ["r-9"],
    "only the report assignment must remain",
  );
});

test("setFormAudience is idempotent — retrying changes nothing", () => {
  state().login("coordinator");
  const form = state().formDocuments.find((f) => f.status === "published");
  const student = userBy((u) => u.role === "student");
  store.setState({ formAssignments: [] });
  const input = {
    formId: form.id,
    dueDate: "2026-04-01",
    students: { userIds: [student.id] },
    supervisors: "none",
  };
  state().setFormAudience(input);
  const once = JSON.stringify(state().formAssignments);
  state().setFormAudience(input);
  const twice = JSON.stringify(state().formAssignments);
  assert.equal(twice, once, "the same save must produce the same rows");
});

test("setFormAudience refuses unpublished forms", () => {
  state().login("coordinator");
  const draft = state().createFormDocument({ title: "D", category: "other" });
  assert.throws(
    () =>
      state().setFormAudience({
        formId: draft,
        students: "all",
        supervisors: "none",
      }),
    /Publish the form/,
  );
});

// ---------------------------------------------------------------------
// Server permission enforcement
// ---------------------------------------------------------------------

test("students and supervisors cannot set a form audience", () => {
  const data = snapshot(state());
  const form = data.formDocuments.find((f) => f.status === "published");
  for (const role of ["student", "supervisor"]) {
    const actor = users().find((u) => u.role === role);
    assert.throws(
      () =>
        authorizeCommand(
          command("setFormAudience", [
            { formId: form.id, students: "all", supervisors: "none" },
          ]),
          data,
          actor,
        ),
      (e) => e instanceof HttpError && e.status === 403,
      `${role} must be denied setFormAudience`,
    );
  }
});

test("recipients outside the school are refused and drafts get a 409", () => {
  const data = snapshot(state());
  const coordinator = users().find((u) => u.role === "coordinator");
  const form = data.formDocuments.find((f) => f.status === "published");
  assert.throws(
    () =>
      authorizeCommand(
        command("setFormAudience", [
          {
            formId: form.id,
            students: { userIds: ["u-stu-does-not-exist"] },
            supervisors: "none",
          },
        ]),
        data,
        coordinator,
      ),
    (e) => e instanceof HttpError && e.status === 403,
    "unknown recipients must be refused",
  );
  const draft = data.formDocuments.find((f) => f.status === "draft");
  assert.ok(draft, "the fixture needs a draft form");
  assert.throws(
    () =>
      authorizeCommand(
        command("setFormAudience", [
          { formId: draft.id, students: "all", supervisors: "none" },
        ]),
        data,
        coordinator,
      ),
    (e) => e instanceof HttpError && e.status === 409,
    "unpublished forms must get a 409",
  );
});

// ---------------------------------------------------------------------
// scopedData — removal keeps submitted answers, hides unfinished drafts
// ---------------------------------------------------------------------

function baseWith(formId, assignmentIds) {
  const data = snapshot(state());
  return {
    ...data,
    formDocuments: data.formDocuments.filter((f) => f.id === formId),
    formAssignments: data.formAssignments.filter((a) =>
      assignmentIds.includes(a.id),
    ),
    formSubmissions: [],
  };
}

const sub = (over) => ({
  id: "sub-1",
  formId: "f",
  formSnapshot: null,
  assignmentId: undefined,
  userId: "u",
  targetStudentId: undefined,
  values: {},
  status: "in_progress",
  startedAt: "2026-01-01T00:00:00.000Z",
  submittedAt: null,
  reviewedAt: null,
  reviewNote: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

test("a removed student keeps reading submitted answers; drafts hide and return on reassign", () => {
  const student = userBy((u) => u.role === "student");
  const form = state().formDocuments.find((f) => f.status === "published");
  state().login("coordinator");
  store.setState({ formAssignments: [] });
  state().setFormAudience({
    formId: form.id,
    students: { userIds: [student.id] },
    supervisors: "none",
  });
  const assignment = state().formAssignments.find((a) => a.formId === form.id);

  const draft = sub({
    id: "sub-draft",
    formId: form.id,
    userId: student.id,
    status: "in_progress",
  });
  const submitted = sub({
    id: "sub-done",
    formId: form.id,
    userId: student.id,
    status: "submitted",
    submittedAt: "2026-01-02T00:00:00.000Z",
  });
  const base = () =>
    baseWith(form.id, [assignment.id].map(String));

  // While assigned: both answers visible, form visible.
  const assigned = { ...base(), formSubmissions: [draft, submitted] };
  const scoped1 = scopedData(assigned, student);
  assert.deepEqual(
    scoped1.formSubmissions.map((s) => s.id).sort(),
    ["sub-done", "sub-draft"],
  );
  assert.ok(scoped1.formDocuments.some((f) => f.id === form.id));

  // Assignment removed: the submitted answer stays readable (and the form
  // with it); the unfinished draft is hidden — never deleted.
  const removed = { ...baseWith(form.id, []), formSubmissions: [draft, submitted] };
  const scoped2 = scopedData(removed, student);
  assert.deepEqual(scoped2.formSubmissions.map((s) => s.id), ["sub-done"]);
  assert.ok(scoped2.formDocuments.some((f) => f.id === form.id));

  // Assigned again: the draft comes back.
  const reassigned = { ...base(), formSubmissions: [draft, submitted] };
  const scoped3 = scopedData(reassigned, student);
  assert.deepEqual(
    scoped3.formSubmissions.map((s) => s.id).sort(),
    ["sub-done", "sub-draft"],
  );

  // The coordinator always sees everything.
  const coord = users().find((u) => u.role === "coordinator");
  const coordScope = scopedData({ ...removed, formSubmissions: [draft, submitted] }, coord);
  assert.equal(coordScope.formSubmissions.length, 2);
});
