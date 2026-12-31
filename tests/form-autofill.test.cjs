const { test } = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load-ts.cjs");
const selectors = load("src/lib/selectors.ts");
const {
  internshipWeekNumber,
} = load("src/domain/journal-period.ts");

const {
  buildFormAutoFillContext,
  resolveAutoFillValue,
  resolveAutoFillForBlock,
} = selectors;

const ctx = buildFormAutoFillContext({
  studentName: "Juan Demo",
  studentNumber: "2026-0001",
  course: "BS Accountancy",
  section: "3-A",
  companyName: "Demo Law Office",
  supervisorName: "Atty. Sara Reyes",
  cumulativeHours: 132.5,
  weekHours: 21,
  weekNumber: "5",
  weekStart: "2026-12-28",
  weekEnd: "2027-01-03",
  requiredHours: 500,
  date: "December 31, 2026",
});

test("explicit block.autoFill wins over label matching", () => {
  // The label says cumulative, but the builder pointed the block at
  // weekHours — the explicit key must win.
  assert.equal(
    resolveAutoFillForBlock(
      { label: "Total Hours Rendered", autoFill: "weekHours" },
      ctx,
    ),
    "21",
  );
  // An explicit key with no data stays blank (never falls back to labels).
  assert.equal(
    resolveAutoFillForBlock({ label: "Company", autoFill: "department" }, ctx),
    "",
  );
  // Without an explicit key, the label fallback applies.
  assert.equal(
    resolveAutoFillForBlock({ label: "Company" }, ctx),
    "Demo Law Office",
  );
});

test("'Total Hours Rendered This Week' is THIS week's hours, not the cumulative total", () => {
  assert.equal(resolveAutoFillValue("Total Hours Rendered This Week", ctx), "21");
  assert.equal(
    resolveAutoFillValue("Hours rendered this week", ctx),
    "21",
  );
  assert.equal(resolveAutoFillValue("No. of Hours This Week", ctx), "21");
  // The plain cumulative labels still resolve to the running total.
  assert.equal(
    resolveAutoFillValue("Cumulative No. of Hours", ctx),
    "132.5",
  );
  assert.equal(resolveAutoFillValue("Total Hours Rendered", ctx), "132.5");
});

test("full name, student id, course, company and supervisor resolve", () => {
  assert.equal(resolveAutoFillValue("Full Name", ctx), "Juan Demo");
  assert.equal(resolveAutoFillValue("Full Name of Student", ctx), "Juan Demo");
  assert.equal(resolveAutoFillValue("Student ID", ctx), "2026-0001");
  assert.equal(resolveAutoFillValue("Course", ctx), "BS Accountancy");
  assert.equal(resolveAutoFillValue("Company", ctx), "Demo Law Office");
  assert.equal(resolveAutoFillValue("Immediate Supervisor", ctx), "Atty. Sara Reyes");
});

test("week number, week start and week end dates resolve (before the generic date)", () => {
  assert.equal(resolveAutoFillValue("Week Number", ctx), "5");
  assert.equal(resolveAutoFillValue("Week no.", ctx), "5");
  assert.equal(resolveAutoFillValue("Week start date", ctx), "2026-12-28");
  assert.equal(resolveAutoFillValue("Week ending", ctx), "2027-01-03");
  // "Week of" style labels hit the week start, not today's date.
  assert.equal(resolveAutoFillValue("Week of", ctx), "2026-12-28");
});

test("required hours resolve", () => {
  assert.equal(resolveAutoFillValue("Required Hours", ctx), "500");
  assert.equal(
    resolveAutoFillValue("Number of hours required", ctx),
    "500",
  );
});

test("missing data or an unclear label leaves the field blank", () => {
  assert.equal(resolveAutoFillValue("Favorite color", ctx), "");
  assert.equal(resolveAutoFillValue("", ctx), "");
  const minimal = buildFormAutoFillContext({ studentName: "Solo Student" });
  assert.equal(resolveAutoFillValue("Supervisor", minimal), "");
  assert.equal(resolveAutoFillValue("Week Number", minimal), "");
  assert.equal(resolveAutoFillValue("Hours this week", minimal), "");
  // The context never invents values for unknown keys.
  assert.equal(minimal.weekHours, undefined);
});

test("the context exposes every auto-fill key the builder offers", () => {
  const out = buildFormAutoFillContext({
    studentName: "A",
    studentNumber: "B",
    course: "C",
    section: "D",
    schoolYear: "E",
    companyName: "F",
    companyAddress: "G",
    supervisorName: "H",
    supervisorTitle: "I",
    requiredHours: 1,
    cumulativeHours: 2,
    weekHours: 3,
    weekNumber: "4",
    weekStart: "2026-12-28",
    weekEnd: "2027-01-03",
    term: "T",
    date: "X",
  });
  for (const key of [
    "studentName",
    "studentNumber",
    "course",
    "section",
    "schoolYear",
    "companyName",
    "companyAddress",
    "supervisorName",
    "supervisorTitle",
    "requiredHours",
    "cumulativeHours",
    "weekHours",
    "weekNumber",
    "weekStart",
    "weekEnd",
    "term",
    "date",
  ]) {
    assert.ok(key in out, `context must expose ${key}`);
  }
});

test("internship week number counts whole weeks from the placement start", () => {
  // Dec 1 → Dec 31 is 30 days = 4 whole weeks + 2 days → week 5.
  assert.equal(internshipWeekNumber("2026-12-01", "2026-12-31"), "5");
  // Still week 1 during the first seven days.
  assert.equal(internshipWeekNumber("2026-12-28", "2026-12-31"), "1");
  assert.equal(internshipWeekNumber("2026-12-28", "2027-01-03"), "1");
  // Exactly 7 days later starts week 2.
  assert.equal(internshipWeekNumber("2026-12-28", "2027-01-04"), "2");
  // No start date (or a future start) stays blank — the field is not guessed.
  assert.equal(internshipWeekNumber(undefined, "2026-12-31"), "");
  assert.equal(internshipWeekNumber("", "2026-12-31"), "");
  assert.equal(internshipWeekNumber("2027-01-15", "2026-12-31"), "");
});
