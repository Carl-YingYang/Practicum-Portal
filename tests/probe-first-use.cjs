/* Probe: FirstUseChecklist — renders for a new student, ticks itself off,
 * dismisses and stays dismissed. */
const { chromium } = require("playwright");
const { startServer } = require("./server-harness.cjs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await (await browser.newContext()).newPage();
  const app = await startServer(3141);
  const login = async (email) => {
    await page.goto(app.baseURL);
    await sleep(400);
    await page.evaluate(async (email) => {
      const session = await (await fetch("/api/auth/session")).json();
      const actor = session.demoAccounts.find((u) => u.email === email);
      if (!actor) throw new Error("no demo account " + email);
      await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: actor.id }),
      });
    }, email);
    await page.goto(app.baseURL);
    await page.waitForFunction(
      () => window.__PORTAL_STORE__?.getState?.()?.currentUser,
      { timeout: 20000 },
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await sleep(700);
  };
  const checklistState = () =>
    page.evaluate(() => {
      const el = document.querySelector('[aria-label="Get started checklist"]');
      if (!el) return null;
      const items = [...el.querySelectorAll("li")].map((li) => ({
        label: li.querySelector("span:nth-of-type(2)")?.textContent,
        done: !!li.querySelector("svg"),
      }));
      return {
        header: el.querySelector("span")?.textContent,
        items,
      };
    });

  // 1. A student without time logs / journals sees the checklist.
  await login("student5@example.test");
  let state = await checklistState();
  console.log("STUDENT5:", JSON.stringify(state));

  // 2. Clock in + out from the dashboard — the clock item ticks itself off.
  const clockBtn = page.locator("aside").getByRole("button", { name: /clock in/i }).first();
  if (await clockBtn.isVisible().catch(() => false)) {
    await clockBtn.click();
    await sleep(1500);
    const outBtn = page.locator("aside").getByRole("button", { name: /clock out/i }).first();
    await outBtn.click();
    await sleep(2000);
  }
  state = await checklistState();
  console.log("AFTER CLOCK:", JSON.stringify(state));

  // 3. Dismiss — gone, and stays gone after a reload.
  await page.getByRole("button", { name: /dismiss/i }).first().click();
  await sleep(500);
  console.log("AFTER DISMISS:", JSON.stringify(await checklistState()));
  await page.reload();
  await sleep(1200);
  console.log("AFTER RELOAD:", JSON.stringify(await checklistState()));

  // 4. A demo student with full history never sees it (all ticked -> hidden).
  await login("student1@example.test");
  console.log("STUDENT1 (full history):", JSON.stringify(await checklistState()));

  await browser.close();
  await app.stop();
})().catch((e) => { console.error("PROBE FAILED:", e.message); process.exit(1); });
