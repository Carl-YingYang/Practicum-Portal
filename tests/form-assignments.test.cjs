const { test } = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load-ts.cjs");
const selectors = load("src/lib/selectors.ts");

const {
  assignedFormsForUser,
  formResponseStats,
  assignmentAppliesTo,
} = selectors;

// ---- fixtures ----------------------------------------------------------
const studentUser = {
  id: "u-stu-s1",
  name: "Ana Student",
  email: "ana@example.test",
  role: "student",
  studentId: "s1",
  accountStatus: "active",
};
const student2User = {
  id: "u-stu-s2",
  name: "Ben Student",
  email: "ben@example.test",
  role: "student",
  studentId: "s2",
  accountStatus: "active",
};
const supervisorUser = {
  id: "u-sup-sup1",
  name: "Sara Supervisor",
  email: "sara@example.test",
  role: "supervisor",
  supervisorId: "sup1",
  accountStatus: "active",
};
// Account users as the store exposes them (used to resolve specific ids).
const users = [studentUser, student2User, supervisorUser];

const form = {
  id: "f1",
  title: "Clearance form",
  description: "",
  category: "other",
  status: "published",
  blocks: [],
  createdBy: "u-coord-c1",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  publishedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
};
const otherForm = { ...form, id: "f2", title: "Other form" };

const base = {
  formId: "f1",
  retired: false,
  targetUserIds: [],
  createdBy: "u-coord-c1",
};

const assignment = (over) => ({
  id: "a-1",
  formId: "f1",
  target: "all_students",
  dueDate: null,
  targetUserIds: [],
  retired: false,
  createdBy: "u-coord-c1",
  createdAt: "2026-01-02T00:00:00.000Z",
  ...over,
});

test("a form assigned to everyone and to one student shows ONE card for that student", () => {
  const assignments = [
    assignment({ id: "a-all", target: "all_students" }),
    assignment({
      id: "a-specific",
      target: "specific_users",
      targetUserIds: ["u-stu-s1"],
    }),
  ];
  const cards = assignedFormsForUser([form], assignments, studentUser);
  assert.equal(cards.length, 1, `expected 1 card, got ${cards.length}`);
  assert.equal(cards[0].form.id, "f1");
});

test("the earliest non-empty due date wins; an empty date never sorts first", () => {
  const assignments = [
    assignment({ id: "a-late", dueDate: "2026-06-30" }),
    assignment({ id: "a-none", dueDate: null }),
    assignment({ id: "a-early", dueDate: "2026-02-01" }),
  ];
  const cards = assignedFormsForUser([form], assignments, studentUser);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].assignment.id, "a-early");
});

test("with only an undated assignment left, the card still shows", () => {
  const assignments = [
    assignment({ id: "a-none", dueDate: null, createdAt: "2026-01-05T00:00:00.000Z" }),
    assignment({ id: "a-none2", dueDate: null, createdAt: "2026-01-03T00:00:00.000Z" }),
  ];
  const cards = assignedFormsForUser([form], assignments, studentUser);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].assignment.id, "a-none2");
});

test("report assignments stay separate: one card per report requirement", () => {
  const assignments = [
    assignment({ id: "a-report-1", reportId: "r1", target: "specific_users", targetUserIds: ["u-stu-s1"] }),
    assignment({ id: "a-report-2", reportId: "r2", target: "specific_users", targetUserIds: ["u-stu-s1"] }),
    assignment({ id: "a-specific", target: "specific_users", targetUserIds: ["u-stu-s1"] }),
  ];
  const cards = assignedFormsForUser([form], assignments, studentUser);
  // Two report rows + one collapsed plain row.
  assert.deepEqual(
    cards.map((c) => c.assignment.id).sort(),
    ["a-report-1", "a-report-2", "a-specific"],
  );
});

test("a different student keeps their own card (specific list does not leak)", () => {
  const assignments = [
    assignment({ id: "a-all", target: "all_students" }),
    assignment({
      id: "a-specific",
      target: "specific_users",
      targetUserIds: ["u-stu-s1"],
      dueDate: "2026-03-01",
    }),
  ];
  const cards = assignedFormsForUser([form], assignments, student2User);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].assignment.id, "a-all");
});

test("retired assignments never apply", () => {
  const assignments = [assignment({ id: "a-all", retired: true })];
  assert.equal(assignmentAppliesTo(assignments[0], studentUser), false);
  assert.equal(assignedFormsForUser([form], assignments, studentUser).length, 0);
});

test("overlapping assignments count each recipient once (coordinator stats)", () => {
  const students = [
    { id: "s1", status: "active" },
    { id: "s2", status: "active" },
    { id: "s3", status: "active" },
  ];
  const supervisors = [{ id: "sup1", status: "active" }];
  const assignments = [
    assignment({ id: "a-all", target: "all_students" }),
    assignment({
      id: "a-specific",
      target: "specific_users",
      targetUserIds: ["u-stu-s1", "u-sup-sup1"],
    }),
  ];
  const stats = formResponseStats(
    form,
    assignments,
    [],
    supervisors,
    students,
    users,
  );
  // 3 students (all_students) — s1 and sup1 overlap with the specific list,
  // so the union is 4, not 5.
  assert.equal(stats.assigned, 4);
});

test("a form with no assignments expects no responses", () => {
  const stats = formResponseStats(form, [], [], [], [], users);
  assert.equal(stats.assigned, 0);
});

test("unrelated published forms are unaffected by the dedupe", () => {
  const assignments = [
    assignment({ id: "a-all", target: "all_students", formId: "f1" }),
    assignment({
      id: "a-f2",
      formId: "f2",
      target: "specific_users",
      targetUserIds: ["u-stu-s1"],
    }),
  ];
  const cards = assignedFormsForUser([form, otherForm], assignments, studentUser);
  assert.equal(cards.length, 2);
});
