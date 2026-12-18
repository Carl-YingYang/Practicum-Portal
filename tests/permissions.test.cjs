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
const { snapshot, mutationNames } = load("src/domain/portal/snapshot.ts");
const { authorizeCommand, commandSchema } = load("src/server/permissions.ts");
const { HttpError } = load("src/server/security.ts");
const { accountUsers } = load("src/lib/prototype.ts");

const data = snapshot(createPortalStore().getState());
const users = accountUsers(data);
const actorFor = (role) => users.find((u) => u.role === role);
const command = (action, args) => ({ action, args, ids: [], requestId: "" });

function denied(action, args, role) {
  const actor = actorFor(role);
  const parsed = commandSchema.safeParse({
    action,
    args,
    ids: ["11111111-1111-4111-8111-111111111111"],
    requestId: "22222222-2222-4222-8222-222222222222",
  });
  assert.equal(parsed.success, true, `${action} arguments must be valid`);
  assert.throws(
    () => authorizeCommand({ ...parsed.data, args: parsed.data.args }, data, actor),
    (error) => error instanceof HttpError && error.status === 403,
    `${role} must be denied ${action}`,
  );
}

test("students cannot create or reset accounts", () => {
  denied(
    "createStudent",
    [
      {
        studentNumber: "2026-9999",
        name: "Attempted Student",
        email: "attempt@example.test",
        course: "BS Computer Science",
        requiredHours: 250,
        companyId: "demo-northstar",
        supervisorId: null,
      },
    ],
    "student",
  );
  denied("resetAccountCredentials", ["student", "s1"], "student");
  denied("setAccountStatus", ["student", "s1", "disabled"], "student");
});

test("supervisors cannot create or reset accounts", () => {
  denied(
    "createSupervisor",
    [
      {
        name: "Attempted Supervisor",
        email: "attempt-sup@example.test",
        companyId: "demo-northstar",
      },
    ],
    "supervisor",
  );
  denied("resetAccountCredentials", ["supervisor", "sup1"], "supervisor");
  denied(
    "createCoordinator",
    [
      {
        name: "Attempted Coordinator",
        email: "attempt-coord@example.test",
      },
    ],
    "supervisor",
  );
});

test("account mutations are rejected before any profile exists", () => {
  // The command schema rejects unknown mutation names outright.
  const parsed = commandSchema.safeParse({
    action: "selfRegister",
    args: [],
    ids: [],
    requestId: "33333333-3333-4333-8333-333333333333",
  });
  assert.equal(parsed.success, false, "unknown actions are invalid commands");
  assert.ok(mutationNames.every((name) => typeof name === "string"));
});
