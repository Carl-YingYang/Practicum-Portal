/**
 * Final click-through: student, supervisor and coordinator flows on the
 * production build, exercising this revision's new behaviour:
 *  - student journal: week picker + one-journal-per-week
 *  - time clock: "Automatically time me out at"
 *  - notifications: single mute toggle
 *  - coordinator form editor: code view layout
 * Screenshots at 390px (phone) land in /home/z/my-project/download/walkthrough-final/.
 * Console errors are collected for every role.
 */
const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright");

const OUT = "/home/z/my-project/download/walkthrough-final";

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const { startServer } = require("../tests/server-harness.cjs");
  const server = await startServer(3217, {}, "start", {});
  const consoleProblems = [];
  const browser = await chromium.launch();
  let step = 0;
  async function shot(page, name) {
    step++;
    await page.screenshot({
      path: path.join(OUT, `${String(step).padStart(2, "0")}-${name}.png`),
      fullPage: false,
    });
  }
  try {
    // ---------- STUDENT ----------
    const student = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    student.on("console", (m) => {
      if (m.type() === "error")
        consoleProblems.push(`[student] ${m.text().slice(0, 200)}`);
    });
    const cred = server.credentials.find((c) => c.role === "student");
    await student.goto(server.baseURL + "/", { waitUntil: "networkidle" });
    await student.fill('input[type="email"]', cred.email);
    await student.fill('input[type="password"]', cred.password);
    await student.click('button[type="submit"]');
    await student.waitForTimeout(2200);
    await shot(student, "student-dashboard");

    // Time clock: the auto time out field must be visible.
    await student.evaluate(() =>
      window.__PORTAL_STORE__.setState({
        view: "student.time-clock",
        viewParams: {},
      }),
    );
    await student.waitForTimeout(1200);
    const autoOutVisible = await student
      .locator("#auto-out")
      .isVisible()
      .catch(() => false);
    console.log("auto-out field visible:", autoOutVisible);
    await shot(student, "student-time-clock-auto-out");
    if (autoOutVisible) {
      // Clock in with a custom auto time out, then verify the schedule shows.
      await student.fill("#auto-out", "17:30");
      await student.getByRole("button", { name: /Clock In|Continue/ }).click();
      await student.waitForTimeout(2000);
      const timedOutNote = await student
        .getByText(/Automatically times out at/)
        .isVisible()
        .catch(() => false);
      console.log("active session shows schedule:", timedOutNote);
      await shot(student, "student-clock-active");
      // Clock out again so the fixture stays clean.
      await student
        .getByRole("button", { name: /End my day/ })
        .click()
        .catch(() => {});
      await student.waitForTimeout(1500);
    }

    // Journals: the week picker must read like a week, not a date box.
    await student.evaluate(() =>
      window.__PORTAL_STORE__.setState({
        view: "student.journal-new",
        viewParams: {},
      }),
    );
    await student.waitForTimeout(1200);
    const weekPicker = await student
      .locator("#jrnl-week")
      .isVisible()
      .catch(() => false);
    console.log("week picker visible:", weekPicker);
    if (weekPicker) {
      const firstOption = await student
        .locator("#jrnl-week option")
        .first()
        .textContent();
      console.log("first week option:", firstOption.trim());
    }
    await shot(student, "student-journal-week-picker");

    // Notifications: mute toggle without Test sound / volume slider.
    await student
      .locator('button[aria-label*="otification"], button:has([data-slot])')
      .first()
      .click()
      .catch(() => {});
    await student.waitForTimeout(800);
    const testSoundGone =
      (await student.getByText("Test sound").count()) === 0;
    const volumeGone =
      (await student.locator('input[type="range"]').count()) === 0;
    console.log("test sound removed:", testSoundGone, "volume slider removed:", volumeGone);
    await shot(student, "student-notifications-mute");
    await student.close();

    // ---------- SUPERVISOR ----------
    const supervisor = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    supervisor.on("console", (m) => {
      if (m.type() === "error")
        consoleProblems.push(`[supervisor] ${m.text().slice(0, 200)}`);
    });
    const sup = server.credentials.find((c) => c.role === "supervisor");
    await supervisor.goto(server.baseURL + "/", { waitUntil: "networkidle" });
    await supervisor.fill('input[type="email"]', sup.email);
    await supervisor.fill('input[type="password"]', sup.password);
    await supervisor.click('button[type="submit"]');
    await supervisor.waitForTimeout(2200);
    await shot(supervisor, "supervisor-dashboard");
    for (const [view, name] of [
      ["supervisor.interns", "supervisor-interns"],
      ["supervisor.journals", "supervisor-journals"],
      ["supervisor.evaluations", "supervisor-evaluations"],
      ["supervisor.forms", "supervisor-forms"],
    ]) {
      await supervisor.evaluate((v) => {
        window.__PORTAL_STORE__.setState({ view: v, viewParams: {} });
      }, view);
      await supervisor.waitForTimeout(900);
      await shot(supervisor, name);
    }
    await supervisor.close();

    // ---------- COORDINATOR ----------
    const coordinator = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    coordinator.on("console", (m) => {
      if (m.type() === "error")
        consoleProblems.push(`[coordinator] ${m.text().slice(0, 200)}`);
    });
    const coord = server.credentials.find((c) => c.role === "coordinator");
    await coordinator.goto(server.baseURL + "/", { waitUntil: "networkidle" });
    await coordinator.fill('input[type="email"]', coord.email);
    await coordinator.fill('input[type="password"]', coord.password);
    await coordinator.click('button[type="submit"]');
    await coordinator.waitForTimeout(2200);
    await shot(coordinator, "coordinator-dashboard");
    // Forms hub + the form editor code view.
    await coordinator.evaluate(() => {
      const s = window.__PORTAL_STORE__.getState();
      if (!s.formDocuments.some((f) => f.title === "Layout repro form")) {
        s.createFormDocument({
          title: "Layout repro form",
          description: "Walkthrough fixture",
          category: "other",
        });
      }
      const form = window.__PORTAL_STORE__.getState().formDocuments.find(
        (f) => f.title === "Layout repro form",
      );
      window.__PORTAL_STORE__.setState({
        view: "coordinator.form-editor",
        viewParams: { formId: form.id },
      });
    });
    await coordinator.waitForTimeout(1500);
    await coordinator
      .locator("button", { hasText: "Form code" })
      .first()
      .click({ timeout: 8000 })
      .catch((e) => console.log("code tab click failed:", e.message));
    await coordinator.waitForTimeout(700);
    await shot(coordinator, "coordinator-form-code-390");
    for (const [view, name] of [
      ["coordinator.forms", "coordinator-forms"],
      ["coordinator.students", "coordinator-students"],
      ["coordinator.timesheets", "coordinator-timesheets"],
      ["coordinator.settings", "coordinator-settings"],
    ]) {
      await coordinator.evaluate((v) => {
        window.__PORTAL_STORE__.setState({ view: v, viewParams: {} });
      }, view);
      await coordinator.waitForTimeout(900);
      await shot(coordinator, name);
    }
    await coordinator.close();

    await browser.close();
    console.log("=== console errors across roles ===");
    console.log(consoleProblems.length ? consoleProblems.join("\n") : "(none)");
    console.log(`screenshots: ${step} in ${OUT}`);
  } finally {
    await server.stop();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
