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
const { accountUsers } = load("src/lib/prototype.ts");

test("resetAccountCredentials issues a one-time password and forces a change", () => {
  const store = createPortalStore();
  const s = store.getState();
  s.login("coordinator");
  const student = s.students[0];
  const result = s.resetAccountCredentials("student", student.id);
  assert.ok(result.tempPassword, "a temporary password is returned once");
  assert.equal(result.email, student.email);
  assert.equal(result.role, "student");
  // Zustand replaces the state object; read the fresh snapshot.
  const fresh = store.getState();
  const record = fresh.students.find((x) => x.id === student.id);
  assert.equal(record.mustChangePassword, true);
  assert.equal(record.accountStatus, "invited");
  assert.ok(record.password, "the temporary password is held for provisioning");
  const user = accountUsers(fresh).find((u) => u.studentId === student.id);
  assert.equal(user.mustChangePassword, true);
});

test("resetAccountCredentials works for every role", () => {
  const store = createPortalStore();
  const s = store.getState();
  s.login("coordinator");
  const targets = [
    ["student", s.students[0]],
    ["supervisor", s.supervisors[0]],
    ["coordinator", s.coordinators[0]],
  ];
  for (const [role, target] of targets) {
    const result = s.resetAccountCredentials(role, target.id);
    assert.equal(result.role, role);
    assert.ok(result.tempPassword);
    assert.ok(result.name, `${role} reset returns the display name`);
  }
});

test("temporary passwords satisfy the first-login strength rules", () => {
  const store = createPortalStore();
  const s = store.getState();
  s.login("coordinator");
  const result = s.resetAccountCredentials("student", s.students[0].id);
  assert.ok(result.tempPassword.length >= 8);
  assert.ok(/[A-Z]/.test(result.tempPassword));
  assert.ok(/[0-9]/.test(result.tempPassword));
});
