/**
 * Reproduce the form editor / "Form code" layout problems at three widths
 * (1920x1080, 1280x800, 390x844) and collect every console error seen while
 * clicking through the coordinator Forms flows (hunts the duplicate-key
 * `form-1` console warning).
 *
 * Usage: node scripts/repro-form-editor.cjs [before|after]
 * Screenshots land in /home/z/my-project/download/form-editor-<tag>/.
 */
const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright");

const tag = process.argv[2] || "before";
const OUT = `/home/z/my-project/download/form-editor-${tag}`;

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const { startServer } = require("../tests/server-harness.cjs");
  const server = await startServer(3210, {}, "start", {});
  const consoleErrors = [];
  try {
    const browser = await chromium.launch();
    const coordinator = server.credentials.find(
      (c) => c.role === "coordinator",
    );
    const page = await browser.newPage({
      viewport: { width: 1920, height: 1080 },
    });
    page.on("console", (msg) => {
      if (msg.type() === "error" || msg.type() === "warning")
        consoleErrors.push(`[${msg.type()}] ${msg.text()}`);
    });
    page.on("pageerror", (err) => consoleErrors.push(`[pageerror] ${err}`));

    // 1. Sign in.
    await page.goto(server.baseURL + "/", { waitUntil: "networkidle" });
    await page.fill('input[type="email"]', coordinator.email);
    await page.fill('input[type="password"]', coordinator.password);
    await page.click('button[type="submit"]');
    await page.waitForTimeout(2500);

    // 2. Create a form through the same store the UI uses.
    await page.evaluate(() => {
      const s = window.__PORTAL_STORE__.getState();
      if (!s.formDocuments.some((f) => f.title === "Layout repro form")) {
        s.createFormDocument({
          title: "Layout repro form",
          description: "Reproduction fixture for the code view layout.",
          category: "other",
        });
      }
      const form = window.__PORTAL_STORE__.getState().formDocuments.find(
        (f) => f.title === "Layout repro form",
      );
      if (!form) throw new Error("Form was not created");
      // A couple of blocks so the code view has realistic content.
      if (form.blocks.length < 3) {
        s.addFormBlock(form.id, "fill-in");
        s.addFormBlock(form.id, "short-answer");
      }
      window.__PORTAL_STORE__.setState({
        view: "coordinator.form-editor",
        viewParams: { formId: form.id },
      });
    });
    await page.waitForTimeout(2000);

    // 3. Visual builder at 1920.
    await page.screenshot({
      path: path.join(OUT, "visual-1920.png"),
      fullPage: true,
    });

    // 4. Code mode at 1920 (tab is local state — click the tab).
    await page
      .locator("button", { hasText: "Form code" })
      .first()
      .click({ timeout: 10000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, "code-1920.png"), fullPage: true });

    // 5. Laptop width.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, "code-1280.png"), fullPage: true });

    // 6. Phone width.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, "code-390.png"), fullPage: true });

    // 7. Hunt duplicate keys: click through the coordinator flows.
    await page.setViewportSize({ width: 1920, height: 1080 });
    const views = [
      "coordinator.dashboard",
      "coordinator.forms",
      "coordinator.students",
      "coordinator.supervisors",
      "coordinator.timesheets",
    ];
    for (const view of views) {
      await page.evaluate((v) => {
        const s = window.__PORTAL_STORE__.getState();
        if (s.view !== v) window.__PORTAL_STORE__.setState({ view: v, viewParams: {} });
      }, view);
      await page.waitForTimeout(900);
    }

    await browser.close();
    const dup = consoleErrors.filter((e) => /same key|duplicate|form-1/i.test(e));
    console.log("=== console problems mentioning keys ===");
    for (const line of dup) console.log(line);
    console.log("=== all console errors (first 20) ===");
    for (const line of consoleErrors.slice(0, 20)) console.log(line.slice(0, 300));
    console.log(`screenshots in ${OUT}`);
  } finally {
    await server.stop();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
