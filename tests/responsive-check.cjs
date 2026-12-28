/* Full walkthrough + screenshots (Part 2 rewrite).
 * Usage: node tests/responsive-check.cjs [phase]
 *
 * For each role (student, supervisor, coordinator) this test:
 *   1. signs in through the demo endpoint and ASSERTS the session role,
 *   2. walks EVERY screen of that role (sidebar/bottom bar/drawer via the
 *      real buttons, detail screens through the store hook),
 *   3. before each screenshot asserts the signed-in role and the page title,
 *   4. opens every dialog it can reach (header dialogs on the dashboard,
 *      screen-specific dialogs on their screen), asserts it opens, closes it,
 *   5. checks horizontal overflow at several widths + phone landscape.
 *
 * Fails (exit 1) on: wrong role, wrong/missing page title, a dialog that
 * exists but does not open, page-level horizontal overflow, or clipped
 * controls. Saves 390px screenshots under docs/screenshots/responsive/<phase>/390/.
 */
const { chromium } = require("playwright");
const { startServer } = require("./server-harness.cjs");
const { load } = require("./load-ts.cjs");
const fs = require("node:fs");
const phase = process.argv[2] || "walk";

const { viewTitles, navConfig } = load("src/lib/nav.ts");

const PHONE = { width: 390, height: 844 };
const WIDTHS = [320, 360, 390, 430, 768, 1024, 1440];
const LANDSCAPE = { width: 740, height: 360 };

// Every view per role: nav screens + detail/editor screens reachable from them.
const SCREENS = {
  student: [
    ...navConfig.student.map((i) => i.view),
    "student.journal-new",
    "student.journal-view",
    "student.evaluation-view",
    "student.form-view",
  ],
  supervisor: [
    ...navConfig.supervisor.map((i) => i.view),
    "supervisor.intern-view",
    "supervisor.evaluation-new",
    "supervisor.evaluation-view",
    "supervisor.journal-review",
    "supervisor.form-view",
  ],
  coordinator: [
    ...navConfig.coordinator.map((i) => i.view),
    "coordinator.form-editor",
    "coordinator.student-new",
    "coordinator.student-view",
    "coordinator.supervisor-new",
    "coordinator.supervisor-view",
    "coordinator.evaluation-view",
    "coordinator.journal-view",
    "coordinator.timesheets",
  ],
};

// Detail screens need real record ids; each entry builds the params from the
// loaded store data (same data the row buttons would use).
const PARAMS = {
  "student.journal-view":
    "({ journals, currentUser }) => ({ journalId: journals.find(j => j.studentId === currentUser.studentId)?.id })",
  "student.evaluation-view":
    "({ evaluations, currentUser }) => ({ evaluationId: evaluations.find(e => e.studentId === currentUser.studentId)?.id })",
  "student.form-view":
    "({ formAssignments, currentUser }) => { const a = formAssignments.find(x => x.studentId === currentUser.studentId || x.targetUserIds?.includes(currentUser.id)); return a ? { formId: a.formId, assignmentId: a.id } : null; }",
  "supervisor.intern-view":
    "({ students, currentUser }) => ({ studentId: students.find(s => s.supervisorId === currentUser.supervisorId)?.id })",
  "supervisor.evaluation-view":
    "({ evaluations, currentUser, students }) => { const ids = students.filter(s => s.supervisorId === currentUser.supervisorId).map(s => s.id); return { evaluationId: evaluations.find(e => ids.includes(e.studentId))?.id }; }",
  "supervisor.journal-review":
    "({ journals, currentUser, students }) => { const ids = students.filter(s => s.supervisorId === currentUser.supervisorId).map(s => s.id); return { journalId: journals.find(j => ids.includes(j.studentId))?.id }; }",
  "supervisor.form-view":
    "({ formAssignments, currentUser, students }) => { const ids = students.filter(s => s.supervisorId === currentUser.supervisorId).map(s => s.id); const a = formAssignments.find(x => x.studentId && ids.includes(x.studentId)) ?? formAssignments[0]; return a ? { formId: a.formId, studentId: a.studentId ?? ids[0] } : null; }",
  "coordinator.form-editor":
    "({ formDocuments }) => ({ formId: formDocuments[0]?.id })",
  "coordinator.student-view":
    "({ students }) => ({ studentId: students[0]?.id })",
  "coordinator.supervisor-view":
    "({ supervisors }) => ({ supervisorId: supervisors[0]?.id })",
  "coordinator.evaluation-view":
    "({ evaluations }) => ({ evaluationId: evaluations[0]?.id })",
  "coordinator.journal-view":
    "({ journals }) => ({ journalId: journals[0]?.id })",
};

// Screens that can only be reached with a specific record open. Params are
// resolved from the store (PARAMS above); when no record exists the screen is
// skipped with a note, never a failure.
const PARAM_VIEWS = new Set(Object.keys(PARAMS));
// Dialogs that belong to a specific screen. Each `steps` entry is clicked in
// order (open a row menu, switch a tab) and the LAST one must open the dialog.
// If a trigger is absent (no data) it is recorded as a SKIP, never a failure.
// Escape always closes without mutating anything.
const SCREEN_DIALOGS = {
  "student.time-clock": [
    {
      name: "timesheet",
      steps: [{ text: /^timesheet$/i }, { text: /^generate timesheet$/i }],
    },
  ],
  "student.evaluation-view": [{ name: "pdf-preview", steps: [{ text: /pdf/i }] }],
  "coordinator.dashboard": [
    { name: "school-identity", steps: [{ text: /school details/i }] },
  ],
  "coordinator.forms": [
    { name: "form-wizard", steps: [{ text: /^new form$/i }] },
    { name: "assign-form", steps: [{ text: /^assign$/i }] },
    {
      name: "form-preview",
      steps: [
        { selector: "button[aria-label^='Actions for']" },
        { text: /^preview$/i },
      ],
    },
    {
      name: "submission-review",
      steps: [{ text: /^answers$/i }, { selector: "tbody tr" }],
    },
  ],
  "coordinator.students": [
    {
      name: "reassign-supervisor",
      steps: [
        { selector: "button[aria-label='Student actions']" },
        { text: /reassign supervisor/i },
      ],
    },
  ],
  "coordinator.timesheets": [{ name: "timesheet", steps: [{ text: /^view$/i }] }],
  "supervisor.interns": [
    {
      name: "timesheet",
      steps: [{ selector: "button[aria-label^='View timesheet for']" }],
    },
  ],
};
// Header dialogs live on every screen; opened once per role (dashboard).
const HEADER_DIALOGS = [
  {
    name: "how-to-use",
    steps: [{ selector: "button[aria-label='How to use Practo']" }],
  },
  {
    name: "notifications",
    steps: [{ selector: "button[aria-label^='Notifications']" }],
  },
  {
    name: "profile-menu",
    steps: [{ selector: "button[aria-label='Open profile menu']" }],
    expect: "[role='menu']",
  },
  {
    name: "nav-drawer",
    steps: [{ selector: "[data-mobile-navigation-trigger]" }],
    expect: "[data-slot='sheet-content']",
  },
];
// A dialog that is actually open (Radix keeps closed ones mounted briefly).
const OPEN_DIALOG =
  "[data-state='open'][role='dialog'], [data-state='open'][role='alertdialog'], [data-state='open'][data-slot='sheet-content']";

(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext();
  const page = await context.newPage();
  const app = await startServer(3133);
  const dir = `docs/screenshots/responsive/${phase}/390`;
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync("tests/results", { recursive: true });
  const failures = [];
  const skipped = [];
  let shot = 0;

  const storeState = () =>
    page.evaluate(() => {
      const s = window.__PORTAL_STORE__?.getState?.();
      return s
        ? { view: s.view, role: s.currentUser?.role ?? null }
        : null;
    });

  const signIn = async (role) => {
    await page.goto(app.baseURL);
    await page.waitForTimeout(600);
    await page.evaluate(async (role) => {
      const session = await (await fetch("/api/auth/session")).json();
      const actor = (session.demoAccounts ?? []).find((u) => u.role === role);
      if (!actor) throw new Error("no demo account for role " + role);
      const res = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: actor.id }),
      });
      if (!res.ok) throw new Error("demo login failed: " + res.status);
      const check = await (await fetch("/api/auth/session")).json();
      if (check.currentUser?.role !== role)
        throw new Error(
          "session role is " + check.currentUser?.role + " wanted " + role,
        );
    }, role);
    // Fresh load so the client store hydrates from the new session.
    await page.goto(app.baseURL);
    await page.waitForFunction(
      (role) => window.__PORTAL_STORE__?.getState?.()?.currentUser?.role === role,
      role,
      { timeout: 20000 },
    );
    await page.setViewportSize(PHONE);
    await page.waitForTimeout(500);
  };

  const goTo = async (role, view) => {
    let via = "hook";
    if (!PARAM_VIEWS.has(view)) {
      // Bottom bar first, then the drawer ("Open navigation").
      const bar = page.locator(`[data-nav="${view}"]`).first();
      if (await bar.isVisible().catch(() => false)) {
        await bar.click();
        via = "bottom-bar";
      } else {
        await page
          .locator("[data-mobile-navigation-trigger]")
          .click({ timeout: 3000 })
          .catch(() => {});
        const drawerItem = page.locator(`[data-nav="${view}"]`).first();
        if (await drawerItem.isVisible().catch(() => false)) {
          await drawerItem.click();
          via = "drawer";
        } else {
          await page.keyboard.press("Escape");
        }
      }
    }
    const state = await storeState();
    if (!state || state.view !== view || state.role !== role) {
      const resolved = PARAMS[view]
        ? await page.evaluate((src) => {
            const s = window.__PORTAL_STORE__.getState();
            return Function("state", "return (" + src + ")(state)")(s);
          }, PARAMS[view])
        : {};
      if (PARAMS[view] && (!resolved || Object.values(resolved).some((v) => !v))) {
        skipped.push(`${role}/${view}: no data to open this screen (no record id)`);
        return null;
      }
      await page.evaluate(
        ({ view, params }) => {
          window.__PORTAL_STORE__.getState().navigate(view, params);
        },
        { view, params: resolved ?? {} },
      );
      via = via === "hook" ? "hook" : via + "+hook";
    }
    await page.waitForTimeout(700);
    return via;
  };

  const assertScreen = async (role, view, label) => {
    const state = await storeState();
    if (!state) failures.push(`${role}/${view}: store hook missing`);
    if (state && state.role !== role)
      failures.push(
        `${role}/${view}: WRONG ROLE on screen — signed in as "${state.role}"`,
      );
    if (state && state.view !== view)
      failures.push(
        `${role}/${view}: screen shows view "${state.view}" instead (${label})`,
      );
    const h1 = await page
      .locator("main h1")
      .first()
      .textContent({ timeout: 5000 })
      .catch(() => null);
    const expectedTitle = viewTitles[view];
    if (!expectedTitle) failures.push(`${role}/${view}: no viewTitles entry`);
    if (view.endsWith(".dashboard")) {
      // Dashboards render their own greeting instead of the nav title.
      if (!h1 || !h1.trim())
        failures.push(`${role}/${view}: dashboard has no visible h1 title`);
    } else if (PARAM_VIEWS.has(view)) {
      // Detail screens show the record's own name/date — must be a real
      // label, never empty or a raw undefined/null.
      const bad =
        !h1 ||
        !h1.trim() ||
        /^(undefined|null|\[object)/i.test(h1.trim());
      if (bad)
        failures.push(
          `${role}/${view}: detail screen has no usable title (got "${h1?.trim()}")`,
        );
    } else if (!h1 || h1.trim() !== expectedTitle) {
      failures.push(
        `${role}/${view}: page title is "${h1?.trim()}" expected "${expectedTitle}"`,
      );
    }
    return h1?.trim();
  };

  const checkOverflow = async (role, view, kind) => {
    const { overflow } = await page.evaluate(() => ({
      overflow:
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    }));
    if (overflow > 1)
      failures.push(
        `${role}/${view}@${kind}: horizontal overflow ${overflow}px`,
      );
  };

  const checkClipped = async (role, view, kind) => {
    const clipped = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const scrollableX = (el) => {
        // Elements inside a horizontally scrollable container can be brought
        // into view by scrolling that container — not clipped.
        for (
          let a = el.parentElement;
          a && a !== document.body;
          a = a.parentElement
        ) {
          const s = getComputedStyle(a);
          if (
            /(auto|scroll)/.test(s.overflowX) &&
            a.scrollWidth > a.clientWidth
          )
            return true;
        }
        return false;
      };
      const offenders = [];
      for (const el of document.querySelectorAll(
        'button, a, input, select, [role="button"], td, th',
      )) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (rect.right > vw + 2 && rect.left < vw) {
          if (scrollableX(el)) continue;
          offenders.push(
            `${el.tagName}.${String(el.className).slice(0, 40)} right=${Math.round(rect.right)}`,
          );
        }
        if (rect.left < -2 && rect.right > 0) {
          if (scrollableX(el)) continue;
          offenders.push(
            `${el.tagName}.${String(el.className).slice(0, 40)} left=${Math.round(rect.left)}`,
          );
        }
      }
      return offenders.slice(0, 6);
    });
    for (const c of clipped)
      failures.push(`${role}/${view}@${kind}: clipped control ${c}`);
  };

  const tryDialog = async (role, view, spec) => {
    // Walk the step chain; every step must be visible to click.
    for (let i = 0; i < spec.steps.length; i++) {
      const step = spec.steps[i];
      let el;
      if (step.selector) {
        el = page.locator(step.selector).first();
      } else {
        // Accessible-name matching across the roles a trigger can have
        // (button, dropdown menu item, tab), then table rows as fallback.
        const candidates = [
          page.getByRole("button", { name: step.text }).first(),
          page.getByRole("menuitem", { name: step.text }).first(),
          page.getByRole("tab", { name: step.text }).first(),
          page
            .locator("main button, main [role='tab'], main a")
            .filter({ hasText: step.text })
            .first(),
          page.locator("tbody tr").filter({ hasText: step.text }).first(),
        ];
        el = candidates[0];
        for (const c of candidates) {
          if (await c.isVisible().catch(() => false)) {
            el = c;
            break;
          }
        }
      }
      const isLast = i === spec.steps.length - 1;
      if (!(await el.isVisible().catch(() => false))) {
        const inDom = step.selector
          ? await page.locator(step.selector).count()
          : -1;
        skipped.push(
          `${role}/${view}: no visible trigger for "${spec.name}"${isLast ? "" : " (step " + i + ")"}${inDom >= 0 ? ` [${inDom} in DOM]` : ""}`,
        );
        return;
      }
      await el.click({ timeout: 4000 }).catch(() => {
        skipped.push(
          `${role}/${view}: trigger "${spec.name}" step ${i} not clickable`,
        );
      });
      if (!isLast) await page.waitForTimeout(400);
    }
    const dialog = page
      .locator(spec.expect ?? OPEN_DIALOG)
      .first();
    const opened = await dialog
      .waitFor({ state: "visible", timeout: 4000 })
      .then(() => true)
      .catch(() => false);
    if (!opened) {
      failures.push(`${role}/${view}: dialog "${spec.name}" did not open`);
      return;
    }
    await page.waitForTimeout(350);
    await page.screenshot({
      path: `${dir}/${String(++shot).padStart(2, "0")}-${role}-${view.split(".")[1]}-dlg-${spec.name}.jpg`,
      type: "jpeg",
      quality: 50,
    });
    // Close it: Escape (twice for menus -> dialogs), then verify nothing is
    // still open.
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(450);
    const stillOpen = await page
      .locator(spec.expect ?? OPEN_DIALOG)
      .first()
      .isVisible()
      .catch(() => false);
    if (stillOpen)
      failures.push(`${role}/${view}: dialog "${spec.name}" does not close`);
  };

  const walkRole = async (role, withFixture) => {
    await signIn(role);
    const sessionRole = await page.evaluate(async () => {
      const s = await (await fetch("/api/auth/session")).json();
      return s.currentUser?.role ?? null;
    });
    if (sessionRole !== role)
      failures.push(`${role}: session role is "${sessionRole}" after sign-in`);

    if (withFixture) {
      // Worst-case content: a very long student name and email in every list.
      await page.evaluate(async () => {
        const longName =
          "Maria Consuelo de los Angeles-Maximiliana van der Berg y Santos-Reyes III";
        const longEmail =
          "maria.consuelo.delosangeles.maximiliana.vandenberg@universityregistrar-office.example-long-domain.edu.ph";
        await fetch("/api/portal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "createStudent",
            args: [
              {
                studentNumber: "2026-00099",
                name: longName,
                email: longEmail,
                course: "BS Information Technology",
                requiredHours: 500,
              },
            ],
            ids: [
              globalThis.crypto.randomUUID(),
              globalThis.crypto.randomUUID(),
            ],
            requestId: globalThis.crypto.randomUUID(),
          }),
        });
      }).catch(() => {});
    }

    for (const view of SCREENS[role]) {
      const short = view.split(".")[1];
      const via = await goTo(role, view);
      if (!via) continue; // skipped: no data for this screen
      await page.setViewportSize(PHONE);
      await page.waitForTimeout(500);
      await assertScreen(role, view, `via ${via}`);

      await checkOverflow(role, view, "390");
      if (view.endsWith(".dashboard")) {
        for (const spec of HEADER_DIALOGS)
          await tryDialog(role, view, spec);
      }
      for (const spec of SCREEN_DIALOGS[view] ?? [])
        await tryDialog(role, view, spec);
      await checkClipped(role, view, "390");
      await page.screenshot({
        path: `${dir}/${String(++shot).padStart(2, "0")}-${role}-${short}.jpg`,
        type: "jpeg",
        quality: 50,
        fullPage: false,
      });

      for (const w of WIDTHS) {
        if (w === 390) continue;
        await page.setViewportSize({
          width: w,
          height: w <= 500 ? 844 : w <= 800 ? 1024 : 900,
        });
        await page.waitForTimeout(300);
        await checkOverflow(role, view, String(w));
        if (w === 320) await checkClipped(role, view, "320");
      }
      await page.setViewportSize(LANDSCAPE);
      await page.waitForTimeout(350);
      await checkOverflow(role, view, "landscape");
      await page.setViewportSize(PHONE);
    }
  };

  await walkRole("student", false);
  await walkRole("supervisor", false);
  await walkRole("coordinator", true);

  console.log(
    `WALKTHROUGH: ${failures.length} failure(s), ${skipped.length} skipped trigger(s), ${shot} screenshots`,
  );
  for (const f of failures) console.log("  FAIL -", f);
  for (const s of skipped) console.log("  skip -", s);
  fs.writeFileSync(
    `tests/results/responsive-${phase}.txt`,
    [...failures.map((f) => "FAIL - " + f), ...skipped.map((s) => "skip - " + s)].join("\n") ||
      "clean",
  );
  await browser.close();
  await app.stop();
  if (failures.length > 0) process.exitCode = 1;
})().catch((error) => {
  console.error("WALKTHROUGH CRASHED:", error);
  process.exit(1);
});
