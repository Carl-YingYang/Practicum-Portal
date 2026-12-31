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
const { snapshot, dataKeys } = load("src/domain/portal/snapshot.ts");
const { scopedData } = load("src/server/permissions.ts");
const { accountUsers } = load("src/lib/prototype.ts");

const store = createPortalStore();
const state = () => store.getState();
const users = () => accountUsers(snapshot(state()));

test("scopedData returns EVERY data key for students and supervisors", () => {
  const data = snapshot(state());
  for (const role of ["student", "supervisor"]) {
    const actor = users().find((u) => u.role === role);
    const scoped = scopedData(data, actor);
    for (const key of dataKeys)
      assert.ok(
        key in scoped,
        `${role} scope must carry an explicit "${key}" field`,
      );
    // The old implementation spread ...data first; prove the shape is now
    // exactly the listed keys — nothing shared by default.
    assert.deepEqual(Object.keys(scoped).sort(), [...dataKeys].sort());
  }
});

test("supervisor A never receives supervisor B's cohort data", () => {
  const data = snapshot(state());
  const supervisors = data.supervisors.filter((s) => s.status === "active");
  if (supervisors.length < 2) return; // fixture needs two supervisors
  const [a, b] = supervisors;
  const actorA = users().find((u) => u.supervisorId === a.id);
  const actorB = users().find((u) => u.supervisorId === b.id);
  const scopeA = scopedData(data, actorA);
  const bStudentIds = data.students
    .filter((s) => s.supervisorId === b.id)
    .map((s) => s.id);
  assert.ok(bStudentIds.length > 0, "fixture: B has interns");
  for (const s of scopeA.students)
    assert.equal(
      s.supervisorId,
      a.id,
      "A's student list contains only A's interns",
    );
  assert.ok(
    !scopeA.students.some((s) => bStudentIds.includes(s.id)),
    "none of B's students leak into A's scope",
  );
  assert.ok(
    !scopeA.timeLogs.some((t) => bStudentIds.includes(t.userId)),
    "B's interns' attendance is invisible to A",
  );
  assert.ok(
    !scopeA.journals.some((j) => bStudentIds.includes(j.studentId)),
    "B's interns' journals are invisible to A",
  );
  assert.ok(
    !scopeA.evaluations.some((e) => bStudentIds.includes(e.studentId)),
    "B's interns' evaluations are invisible to A",
  );
  assert.ok(
    !scopeA.formSubmissions.some((s) => actorB && s.userId === actorB.id),
    "B's own answers are invisible to A",
  );
});

test("a student's scope carries only their own records", () => {
  const data = snapshot(state());
  const actor = users().find((u) => u.role === "student");
  const scoped = scopedData(data, actor);
  assert.ok(
    scoped.students.every((s) => s.id === actor.studentId),
    "one student row: themselves",
  );
  assert.ok(scoped.coordinators.length === 0, "no coordinator records");
  assert.ok(
    scoped.timeLogs.every((t) => t.userId === actor.studentId),
    "only their attendance",
  );
});
