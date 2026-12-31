/** THREE-ROLE CLICK-THROUGH — coordinator, supervisor and student walk the
 * real UI in Chromium while every console message is captured. The student
 * has an OVERLAPPING assignment (assigned to all_students AND to their
 * account specifically) and must see exactly ONE card, with zero console
 * errors — including the old "two children with the same key, `form-1`"
 * warning. The supervisor's single-response form must not say
 * "0 of 1 students done". */
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { chromium } = require("playwright");
const { startServer } = require("./server-harness.cjs");

(async () => {
  const app = await startServer(3316);
  const stamp = Date.now();
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM_PATH ??
      "/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome",
  });
  const consoleMessages = [];
  const capture = (page) => {
    page.on("console", (msg) => {
      if (["error", "warning"].includes(msg.type()))
        consoleMessages.push(`${msg.type()}: ${msg.text()}`);
    });
    page.on("pageerror", (err) => consoleMessages.push(`pageerror: ${err.message}`));
  };
  const cmd = (ctx, action, args) =>
    ctx.post("/api/portal", {
      data: {
        action,
        args,
        ids: Array.from({ length: 8 }, () => randomUUID()),
        requestId: randomUUID(),
      },
    });

  try {
    // ---------- fixture: coordinator + overlapping assignment ------------
    const ctx = await (await import("playwright")).request.newContext({
      baseURL: app.baseURL,
      extraHTTPHeaders: { Origin: app.baseURL },
    });
    await ctx.post("/api/auth/coordinator-signup", {
      data: {
        name: "Walk Coord",
        email: `walk-coord-${stamp}@example.test`,
        password: "Walktest7A",
      },
    });
    const link = await (
      await ctx.post("/api/registration-link", { data: { action: "rotate" } })
    ).json();
    const token = decodeURIComponent(link.url.split("token=")[1]);
    const supEmail = `walk-sup-${stamp}@example.test`;
    const stuEmail = `walk-stu-${stamp}@example.test`;
    await ctx.post("/api/auth/registration", {
      data: {
        token, role: "supervisor", name: "Walk Sup", email: supEmail,
        password: "Walktest7A",
        supervisor: { companyName: "Walk Corp", companyAddress: "1 Walk St, Sample City" },
      },
    });
    await ctx.post("/api/auth/registration", {
      data: {
        token, role: "student", name: "Walk Student", email: stuEmail,
        password: "Walktest7A",
        student: { studentNumber: "WALK-1", course: "GEN" },
      },
    });
    let portal = await (await ctx.get("/api/portal")).json();
    const sup = portal.data.supervisors.find((s) => s.email === supEmail);
    const stu = portal.data.students.find((s) => s.email === stuEmail);
    await cmd(ctx, "setAccountStatus", ["supervisor", sup.id, "active"]);
    await cmd(ctx, "updateStudent", [stu.id, { supervisorId: sup.id }]);
    // The overlapping form: published, assigned to ALL students AND to the
    // one student specifically (the Task-1 duplication bug).
    await cmd(ctx, "createFormDocument", [
      { title: "Walk clearance", description: "One page form", category: "other" },
    ]);
    portal = await (await ctx.get("/api/portal")).json();
    const form = portal.data.formDocuments.find((f) => f.title === "Walk clearance");
    await cmd(ctx, "publishFormDocument", [form.id]);
    const accounts = await (await ctx.get("/api/portal")).json();
    // The student's ACCOUNT id (u-stu-<profile>) for the specific list.
    const studentAccountId = `u-stu-${stu.id}`;
    await cmd(ctx, "assignForm", [
      { formId: form.id, target: "all_students" },
    ]);
    await cmd(ctx, "assignForm", [
      { formId: form.id, target: "specific_users", targetUserIds: [studentAccountId] },
    ]);
    // A second form for the supervisor's single-response check.
    await cmd(ctx, "createFormDocument", [
      { title: "Walk supervisor form", description: "", category: "program" },
    ]);
    portal = await (await ctx.get("/api/portal")).json();
    const supForm = portal.data.formDocuments.find((f) => f.title === "Walk supervisor form");
    await cmd(ctx, "publishFormDocument", [supForm.id]);
    await cmd(ctx, "assignForm", [{ formId: supForm.id, target: "all_supervisors" }]);
    const coordAccount = await anon2();
    async function anon2() {
      const c = await (await import("playwright")).request.newContext({
        baseURL: app.baseURL,
        extraHTTPHeaders: { Origin: app.baseURL },
      });
      await c.post("/api/auth/login", {
        data: {
          email: `walk-coord-${stamp}@example.test`,
          password: "Walktest7A",
        },
      });
      return c;
    }

    // ---------- COORDINATOR: manage assignment dialog ---------------------
    const coordPage = await browser.newPage();
    capture(coordPage);
    await coordPage.goto(app.baseURL + "/");
    await coordPage.fill('input[name="email"], #email, input[type="email"]', `walk-coord-${stamp}@example.test`);
    await coordPage.fill('input[name="password"], #password, input[type="password"]', "Walktest7A");
    await coordPage.keyboard.press("Enter");
    await coordPage.waitForTimeout(2500);
    assert.equal(await coordPage.url(), app.baseURL + "/", "coordinator lands on the portal");
    // Open Forms hub via the nav.
    const formsNav = coordPage.locator("text=Forms").first();
    await formsNav.click();
    await coordPage.waitForTimeout(1200);
    // The assigned form's card must read "Manage assignment".
    const manage = coordPage.locator('button:has-text("Manage assignment")').first();
    await manage.waitFor({ timeout: 10000 });
    await manage.click();
    await coordPage.waitForTimeout(800);
    // The dialog shows the current audience preselected: Students = Everyone.
    const everyoneSelected = coordPage.locator("fieldset:has-text('Students') button:has-text('Everyone')");
    assert.ok(await everyoneSelected.count(), "dialog shows the audience picker");
    await coordPage.screenshot({ path: "/tmp/walk-coord-manage.png", fullPage: false });

    // ---------- STUDENT: one card, no console errors ----------------------
    const studentPage = await browser.newPage();
    capture(studentPage);
    await studentPage.goto(app.baseURL + "/");
    await studentPage.fill('input[name="email"], #email, input[type="email"]', stuEmail);
    await studentPage.fill('input[name="password"], #password, input[type="password"]', "Walktest7A");
    await studentPage.keyboard.press("Enter");
    await studentPage.waitForTimeout(2500);
    // Go to Forms.
    const stuForms = studentPage.locator("text=Forms").first();
    await stuForms.click();
    await studentPage.waitForTimeout(1500);
    const cards = await studentPage.locator("text=Walk clearance").count();
    assert.equal(cards, 1, `overlapping assignment shows ONE card (got ${cards})`);
    await studentPage.screenshot({ path: "/tmp/walk-student-forms.png", fullPage: false });

    // ---------- SUPERVISOR: no "0 of 1 students done" ---------------------
    const supPage = await browser.newPage();
    capture(supPage);
    await supPage.goto(app.baseURL + "/");
    await supPage.fill('input[name="email"], #email, input[type="email"]', supEmail);
    await supPage.fill('input[name="password"], #password, input[type="password"]', "Walktest7A");
    await supPage.keyboard.press("Enter");
    await supPage.waitForTimeout(2500);
    const supFormsNav = supPage.locator("text=Forms").first();
    await supFormsNav.click();
    await supPage.waitForTimeout(1500);
    const card = await supPage.locator("text=Walk supervisor form").count();
    assert.ok(card >= 1, "supervisor sees their form");
    const badLine = await supPage.locator("text=/0 of 1 student/").count();
    assert.equal(badLine, 0, "no '0 of 1 students done' next to One response — yours");
    await supPage.screenshot({ path: "/tmp/walk-sup-forms.png", fullPage: false });

    // ---------- console verdict -------------------------------------------
    const relevant = consoleMessages.filter(
      (m) =>
        !m.includes("ObjectMultiplex") && // MetaMask browser extension noise
        !m.includes("Download the React DevTools") &&
        !m.includes("third-party cookie"),
    );
    assert.deepEqual(
      relevant,
      [],
      `console must be clean for all three roles:\n${relevant.join("\n")}`,
    );
    console.log("PASS coordinator Manage assignment dialog opens");
    console.log("PASS student sees ONE card for the overlapping assignment");
    console.log("PASS supervisor single-response form has no '0 of 1 students done'");
    console.log("PASS browser console is clean for all three roles");
    await browser.close();
    process.exit(0);
  } catch (e) {
    console.error(e);
    try { await browser.close(); } catch {}
    process.exit(1);
  }
})();
