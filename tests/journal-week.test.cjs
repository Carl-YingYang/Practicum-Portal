const { test } = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load-ts.cjs");
const { createPortalStore } = load("src/domain/portal/engine.ts");
const { snapshot } = load("src/domain/portal/snapshot.ts");
const { authorizeCommand, commandSchema } = load("src/server/permissions.ts");
const { HttpError } = load("src/server/security.ts");
const { DomainError } = load("src/domain/errors.ts");
const {
  weekMonday,
  snapDateToCadence,
  weekLabel,
  journalForPeriod,
} = load("src/domain/journal-period.ts");

const command = (action, args) => ({ action, args, ids: [], requestId: "" });

function authorized(action, args, data, actor) {
  const parsed = commandSchema.safeParse({
    action,
    args,
    ids: ["11111111-1111-4111-8111-111111111111"],
    requestId: "22222222-2222-4222-8222-222222222222",
  });
  assert.equal(parsed.success, true, `${action} arguments must be valid`);
  const command = { ...parsed.data, args: parsed.data.args };
  authorizeCommand(command, data, actor);
  // validateCommandArguments replaced command.args with the parsed clone and
  // authorizeCommand may normalise it further (Monday snapping, hours) —
  // exactly what executeCommand feeds the engine, so return those args.
  return command.args;
}

/** A school snapshot with one student who has attendance in one week. */
function scenario() {
  const data = snapshot(createPortalStore().getState());
  return {
    ...data,
    journals: [],
    timeLogs: [
      {
        id: "tl-test-1",
        userId: "s1",
        role: "student",
        clockInAt: "2026-12-29T01:00:00.000Z",
        clockOutAt: "2026-12-29T05:00:00.000Z",
        durationMs: null,
        createdAt: "2026-12-29T01:00:00.000Z",
      },
    ],
  };
}

function studentActor(data) {
  const { accountUsers } = load("src/lib/prototype.ts");
  return accountUsers(data).find((u) => u.role === "student");
}

test("weekly journal dates snap to the Monday of their week, across year boundaries", () => {
  // Thu 2027-01-01 and Sun 2027-01-03 belong to the Mon 2026-12-28 week.
  assert.equal(weekMonday("2027-01-01"), "2026-12-28");
  assert.equal(weekMonday("2027-01-03"), "2026-12-28");
  assert.equal(weekMonday("2026-12-28"), "2026-12-28");
  // The following Monday starts a new period.
  assert.equal(weekMonday("2027-01-04"), "2027-01-04");
  // Mid-week dates snap for weekly cadence only; other cadences keep the day.
  assert.equal(snapDateToCadence("2026-12-30", "weekly"), "2026-12-28");
  assert.equal(snapDateToCadence("2026-12-30", "daily"), "2026-12-30");
  assert.equal(snapDateToCadence("2026-12-30", "twice-weekly"), "2026-12-30");
});

test("the week picker label reads 'Week of Mon, Dec 28, 2026 – Sun, Jan 3, 2027'", () => {
  assert.equal(
    weekLabel("2026-12-28", "2027-01-03"),
    "Week of Mon, Dec 28, 2026 – Sun, Jan 3, 2027",
  );
  // The label still spans the year boundary correctly.
  assert.equal(
    weekLabel("2025-12-29", "2026-01-04"),
    "Week of Mon, Dec 29, 2025 – Sun, Jan 4, 2026",
  );
});

test("the server snaps weekly journal dates to Monday on create", () => {
  const data = scenario();
  const actor = studentActor(data);
  const parsedArgs = authorized(
    "createJournal",
    [
      {
        studentId: "s1",
        date: "2026-12-30", // Wednesday — the server must move it to Monday
        hours: 9,
        tasks: "My tasks",
        learnings: "My learnings",
        submit: false,
      },
    ],
    data,
    actor,
  );
  assert.equal(parsedArgs[0].date, "2026-12-28");
});

test("the server rejects a second journal for the same week on create (any status)", () => {
  const draft = {
    id: "j-draft",
    studentId: "s1",
    date: "2026-12-28",
    hours: 4,
    tasks: "Existing draft",
    learnings: "Existing",
    status: "draft",
    submittedAt: null,
    reviewedAt: null,
    createdAt: "2026-12-29T01:00:00.000Z",
  };
  const data = { ...scenario(), journals: [draft] };
  const actor = studentActor(data);
  assert.throws(
    () =>
      authorized(
        "createJournal",
        [
          {
            studentId: "s1",
            date: "2026-12-30",
            hours: 4,
            tasks: "Another",
            learnings: "Another",
            submit: false,
          },
        ],
        data,
        actor,
      ),
    (error) =>
      error instanceof HttpError &&
      error.status === 409 &&
      /already have a draft journal/.test(error.message),
  );
  // Same rule when the clash is a submitted journal.
  const pending = { ...draft, id: "j-pending", status: "pending" };
  const data2 = { ...scenario(), journals: [pending] };
  assert.throws(
    () =>
      authorized(
        "createJournal",
        [
          {
            studentId: "s1",
            date: "2026-12-28",
            hours: 4,
            tasks: "Another",
            learnings: "Another",
            submit: false,
          },
        ],
        data2,
        studentActor(data2),
      ),
    (error) =>
      error instanceof HttpError && error.status === 409,
  );
});

test("the server rejects an update that would move a journal into an occupied week", () => {
  const draft = {
    id: "j-draft",
    studentId: "s1",
    date: "2026-12-28",
    hours: 4,
    tasks: "Draft",
    learnings: "Draft",
    status: "draft",
    submittedAt: null,
    reviewedAt: null,
    createdAt: "2026-12-29T01:00:00.000Z",
  };
  const approved = {
    id: "j-approved",
    studentId: "s1",
    date: "2026-12-21",
    hours: 8,
    tasks: "Approved week",
    learnings: "Approved",
    status: "approved",
    submittedAt: "2026-12-27T01:00:00.000Z",
    reviewedAt: "2026-12-27T02:00:00.000Z",
    createdAt: "2026-12-21T01:00:00.000Z",
  };
  const data = { ...scenario(), journals: [draft, approved] };
  const actor = studentActor(data);
  assert.throws(
    () =>
      authorized(
        "updateJournalDraft",
        ["j-draft", { date: "2026-12-22", hours: 4, tasks: "x", learnings: "y" }],
        data,
        actor,
      ),
    (error) => error instanceof HttpError && error.status === 409,
  );
  // Updating within its own week is fine (the journal itself is exempt).
  authorized(
    "updateJournalDraft",
    ["j-draft", { date: "2026-12-30", hours: 4, tasks: "x", learnings: "y" }],
    data,
    actor,
  );
});

test("students may delete their own draft; submitted journals and other roles cannot", () => {
  const draft = {
    id: "j-draft",
    studentId: "s1",
    date: "2026-12-28",
    hours: 4,
    tasks: "Draft",
    learnings: "Draft",
    status: "draft",
    submittedAt: null,
    reviewedAt: null,
    createdAt: "2026-12-29T01:00:00.000Z",
  };
  const data = { ...scenario(), journals: [draft] };
  const { accountUsers } = load("src/lib/prototype.ts");
  const student = accountUsers(data).find((u) => u.role === "student");
  const supervisor = accountUsers(data).find((u) => u.role === "supervisor");
  authorized("deleteJournal", ["j-draft"], data, student);
  assert.throws(
    () => authorized("deleteJournal", ["j-draft"], data, supervisor),
    (error) => error instanceof HttpError && error.status === 403,
  );
  const pending = { ...draft, id: "j-pending", status: "pending" };
  const data2 = { ...scenario(), journals: [pending] };
  assert.throws(
    () => authorized("deleteJournal", ["j-pending"], data2, student),
    (error) =>
      error instanceof HttpError &&
      error.status === 403 &&
      /Submitted journals cannot be deleted/.test(error.message),
  );
});

test("the engine blocks a duplicate week, allows deleting a draft, protects submitted journals", () => {
  const store = createPortalStore();
  store.getState().login("student");
  const s = () => store.getState();
  // Seed journals live in May–June 2025, so the 2026-12-28 week is free.
  const first = s().createJournal({
    studentId: s().currentUser.studentId,
    date: "2026-12-28",
    hours: 4,
    tasks: "Week entry",
    learnings: "Week entry",
    submit: false,
  });
  // A fast double click / retry must not create a second record for the week.
  assert.throws(
    () =>
      s().createJournal({
        studentId: s().currentUser.studentId,
        date: "2026-12-30",
        hours: 4,
        tasks: "Second",
        learnings: "Second",
        submit: false,
      }),
    (error) => error instanceof DomainError && /already have a draft/.test(error.message),
  );
  assert.equal(s().journals.filter((j) => j.studentId === s().currentUser.studentId && j.date === "2026-12-28").length, 1);
  // Moving the draft into the week of an approved seed journal (j1, 2025-06-09) is blocked.
  assert.throws(
    () =>
      s().updateJournalDraft(first, {
        date: "2025-06-10",
        hours: 4,
        tasks: "Moved",
        learnings: "Moved",
      }),
    (error) => error instanceof DomainError,
  );
  // The engine snaps a mid-week draft date to that week's Monday.
  assert.equal(
    s().journals.find((j) => j.id === first)?.date,
    "2026-12-28",
  );
  // Draft can be deleted after confirming.
  s().deleteJournal(first);
  assert.equal(s().journals.find((j) => j.id === first), undefined);
  // A submitted journal cannot be deleted.
  const submitted = s().createJournal({
    studentId: s().currentUser.studentId,
    date: "2026-12-28",
    hours: 4,
    tasks: "Week entry",
    learnings: "Week entry",
    submit: true,
  });
  assert.throws(
    () => s().deleteJournal(submitted),
    (error) =>
      error instanceof DomainError && /Submitted journals cannot be deleted/.test(error.message),
  );
});

test("journalForPeriod finds the one journal that covers a week", () => {
  const journals = [
    {
      id: "j-1",
      studentId: "s1",
      date: "2026-12-28",
      status: "approved",
      cadence: undefined,
    },
  ];
  // Mid-week lookups hit the same Monday-dated journal.
  assert.equal(
    journalForPeriod(journals, "s1", "2026-12-31", "weekly")?.id,
    "j-1",
  );
  assert.equal(journalForPeriod(journals, "s1", "2027-01-05", "weekly"), undefined);
  assert.equal(journalForPeriod(journals, "s2", "2026-12-31", "weekly"), undefined);
});
