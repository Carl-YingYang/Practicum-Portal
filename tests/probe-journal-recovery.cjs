/* Probe: journal text survives a failed save (offline) and recovers. */
const { chromium } = require("playwright");
const { startServer } = require("./server-harness.cjs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await (await browser.newContext()).newPage();
  const app = await startServer(3142);
  await page.goto(app.baseURL);
  await sleep(400);
  await page.evaluate(async () => {
    const session = await (await fetch("/api/auth/session")).json();
    const actor = session.demoAccounts.find((u) => u.email === "student5@example.test");
    await fetch("/api/auth/demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: actor.id }),
    });
  });
  await page.goto(app.baseURL);
  await page.waitForFunction(
    () => window.__PORTAL_STORE__?.getState?.()?.currentUser,
    { timeout: 20000 },
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await sleep(600);
  // Open a new journal via the home task button
  await page.getByRole("button", { name: /write your journal/i }).first().click();
  await sleep(900);
  // Type a tasks entry
  const editor = page.locator("textarea").first();
  await editor.fill("Tested offline recovery of journal text end to end.");
  await sleep(250); // before the 750ms autosave fires
  // Kill the network so the autosave fails — text only lives locally now.
  await page.route("**/api/**", (route) => route.abort());
  await sleep(1500); // autosave fires and fails
  const localBefore = await page.evaluate(() =>
    Object.keys(localStorage).filter((k) => k.startsWith("practo:journal-draft")),
  );
  console.log("LOCAL KEYS:", JSON.stringify(localBefore));
  // Reload — page comes back (login survived? cookie + failed API... session fetch fails)
  await page.unroute("**/api/**");
  await page.reload();
  await page.waitForFunction(
    () => window.__PORTAL_STORE__?.getState?.()?.currentUser,
    { timeout: 20000 },
  );
  await sleep(800);
  // Open journal-new again
  await page.evaluate(() => {
    window.__PORTAL_STORE__.getState().navigate("student.journal-new");
  });
  await sleep(1000);
  const recovered = await page.evaluate(() => {
    const note = [...document.querySelectorAll("p")].some((p) =>
      /restored the text/i.test(p.textContent ?? ""),
    );
    const value = document.querySelector("textarea")?.value ?? "";
    return { note, value: value.slice(0, 60) };
  });
  console.log("RECOVERY:", JSON.stringify(recovered));
  await browser.close();
  await app.stop();
})().catch((e) => { console.error("PROBE FAILED:", e.message); process.exit(1); });
