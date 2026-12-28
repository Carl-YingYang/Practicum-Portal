/* Responsive overflow check + screenshots (Part 2).
 * Usage: node tests/responsive-check.cjs before|after
 * Fails (exit 1) on any page-level horizontal overflow at the checked
 * widths; saves low-res screenshots under docs/screenshots/responsive/<phase>/.
 */
const { chromium } = require("playwright");
const { startServer } = require("./server-harness.cjs");
const fs = require("node:fs");
const phase = process.argv[2] || "before";

const WIDTHS = [320, 360, 390, 430, 768, 1024, 1440];
const LANDSCAPE = { width: 740, height: 360 };
const SCREENS = {
  student: ["dashboard", "time-clock", "journals", "connect", "profile"],
  supervisor: ["dashboard", "interns", "requests", "evaluations", "profile"],
  coordinator: ["dashboard", "students", "user-management", "journals", "settings-school"],
};
// View keys per role (src/lib/nav.ts)
const VIEW = {
  student: {
    dashboard: "student.dashboard",
    "time-clock": "student.time-clock",
    journals: "student.journals",
    connect: "student.connect",
    profile: "student.profile",
  },
  supervisor: {
    dashboard: "supervisor.dashboard",
    interns: "supervisor.interns",
    requests: "supervisor.requests",
    evaluations: "supervisor.evaluations",
    profile: "supervisor.profile",
  },
  coordinator: {
    dashboard: "coordinator.dashboard",
    students: "coordinator.students",
    "user-management": "coordinator.user-management",
    journals: "coordinator.journals",
    "settings-school": "coordinator.settings-school",
  },
};

(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext();
  const page = await context.newPage();
  const app = await startServer(3133);
  const dir = `docs/screenshots/responsive/${phase}`;
  fs.mkdirSync(dir, { recursive: true });
  let overflowCount = 0;
  let clippedCount = 0;
  const findings = [];

  // Fixture: a very long name + long email, so lists and cards are tested
  // against realistic worst-case content (E3).
  if (phase === "after") {
    await page.goto(app.baseURL);
    await page.waitForTimeout(400);
    await page.evaluate(async () => {
      const session = await (await fetch("/api/auth/session")).json();
      const actor = session.demoAccounts.find((u) => u.role === "coordinator");
      await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: actor.id }),
      });
      const longName =
        "Maria Consuelo de los Angeles-Maximiliana van der Berg y Santos-Reyes III";
      const longEmail = "maria.consuelo.delosangeles.maximiliana.vandenberg@university registrar-office.example-long-domain.edu.ph";
      await fetch("/api/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "createStudent",
          args: [{
            studentNumber: "2026-00099",
            name: longName,
            email: longEmail,
            course: "BS Information Technology",
            requiredHours: 500,
          }],
          ids: [globalThis.crypto.randomUUID(), globalThis.crypto.randomUUID()],
          requestId: globalThis.crypto.randomUUID(),
        }),
      });
    }).catch(() => {});
  }

  for (const role of Object.keys(SCREENS)) {
    await page.goto(app.baseURL);
    await page.waitForTimeout(400);
    await page.evaluate(async (role) => {
      const session = await (await fetch("/api/auth/session")).json();
      const actor = session.demoAccounts.find((u) => u.role === role);
      await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: actor.id }),
      });
    }, role);

    for (const screen of SCREENS[role]) {
      for (const width of WIDTHS) {
        const height = width <= 500 ? 844 : width <= 800 ? 1024 : 900;
        await page.setViewportSize({ width, height });
        await page.evaluate((view) => {
          const w = window;
          if (w.__PORTAL_STORE__) w.__PORTAL_STORE__.navigate(view);
        }, VIEW[role][screen]).catch(async () => {
          // navigate via sidebar links as fallback: click the nav item text
          await page.getByRole("button", { name: new RegExp(screen.replace("-", " "), "i") }).first().click({ timeout: 2000 }).catch(() => {});
        });
        await page.waitForTimeout(600);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        if (overflow > 1) {
          overflowCount++;
          findings.push(`${role}/${screen}@${width}px overflow=${overflow}px`);
        }
        // Clipped / cut-off elements (E3): anything extending past the
        // viewport that the page cannot scroll to (fixed-width offenders).
        if (width === 320 || width === 390) {
          const clipped = await page.evaluate(() => {
            const vw = document.documentElement.clientWidth;
            const offenders = [];
            for (const el of document.querySelectorAll("button, a, input, select, [role=\"button\"], td, th")) {
              const rect = el.getBoundingClientRect();
              if (rect.width === 0 || rect.height === 0) continue;
              if (rect.right > vw + 2 && rect.left < vw) {
                const style = getComputedStyle(el.parentElement ?? el);
                offenders.push(
                  `${el.tagName}.${String(el.className).slice(0, 40)} right=${Math.round(rect.right)}`,
                );
              }
              if (rect.left < -2 && rect.right > 0) {
                offenders.push(
                  `${el.tagName}.${String(el.className).slice(0, 40)} left=${Math.round(rect.left)}`,
                );
              }
            }
            return offenders.slice(0, 8);
          });
          if (clipped.length) {
            clippedCount += clipped.length;
            findings.push(`${role}/${screen}@${width}px clipped: ${clipped.join(" | ")}`);
          }
        }
        if (width === 320) {
          await page.screenshot({ path: `${dir}/${role}-${screen}-320.jpg`, type: "jpeg", quality: 45, fullPage: false });
        }
        if (width === 390 && screen === "dashboard") {
          await page.screenshot({ path: `${dir}/${role}-${screen}-390.jpg`, type: "jpeg", quality: 45, fullPage: false });
        }
      }
      // phone landscape
      await page.setViewportSize(LANDSCAPE);
      await page.waitForTimeout(400);
      const overflowL = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      if (overflowL > 1) {
        overflowCount++;
        findings.push(`${role}/${screen}@landscape overflow=${overflowL}px`);
      }
    }
  }

  console.log(
    `${phase.toUpperCase()}: ${overflowCount} overflowing view(s), ${clippedCount} clipped control(s)`,
  );
  for (const f of findings) console.log("  -", f);
  fs.writeFileSync(`tests/results/responsive-${phase}.txt`, findings.join("\n") || "none");
  await browser.close();
  await app.stop();
  if (overflowCount > 0) process.exitCode = 1;
})();
