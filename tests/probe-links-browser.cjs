const { chromium } = require("playwright");
const { startServer } = require("./server-harness.cjs");
(async () => {
  const app = await startServer(3167);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on("console", (m) => console.log("CONSOLE:", m.text().slice(0, 120)));
  await page.goto(app.baseURL + "/register?signup=coordinator");
  await page.locator("#coord-name").fill("Probe Coord");
  await page.locator("#coord-email").fill("probe-coord@example.test");
  await page.locator("#coord-password").fill("Probetest7A");
  await page.locator("#coord-confirm").fill("Probetest7A");
  await page.getByRole("button", { name: /Create my workspace/ }).click();
  await page.waitForTimeout(2500);
  const result = await page.evaluate(async () => {
    try {
      const r = await fetch("/api/school-links", { cache: "no-store" });
      const body = await r.text();
      return `${r.status()} ${body.slice(0, 120)}`;
    } catch (e) {
      return `FETCH THREW ${e.message}`;
    }
  });
  console.log("IN-PAGE school-links:", result);
  await browser.close();
  await app.stop();
  process.exit(0);
})().catch((e) => {
  console.error("ERR", e.message);
  process.exit(1);
});
