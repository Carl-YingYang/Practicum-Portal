/** BATCH 1 browser screenshots: coordinator Forms hub (2 tabs), student
 * Forms (tabs), supervisor Forms — at 390px and desktop. Saves JPEGs to
 * /tmp/render and asserts no horizontal overflow. */
const { chromium } = require("playwright");
const { startServer } = require("./server-harness.cjs");
const fs = require("node:fs");

(async () => {
  const app = await startServer(3144);
  fs.mkdirSync("/tmp/render", { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  let failed = "";

  async function shoot(width, label, shots) {
    const page = await browser.newPage({
      viewport: { width, height: 850 },
      deviceScaleFactor: 1,
    });
    page.on("pageerror", (err) => errors.push(err.message));
    try {
      async function login(role) {
        await page.goto(app.baseURL);
        await page.evaluate(async (role) => {
          const session = await (await fetch("/api/auth/session")).json();
          const user = session.demoAccounts.find(
            (u) => u.email === `${role}1@example.test`,
          );
          const response = await fetch("/api/auth/demo", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId: user.id }),
          });
          if (!response.ok) throw new Error(await response.text());
        }, role);
        await page.reload();
        await page.getByRole("heading", { name: /Hello,/ }).waitFor();
      }
      async function nav(label) {
        const dialogButton = page
          .getByRole("dialog")
          .getByRole("button", { name: new RegExp("^" + label + "(?: |$)") })
          .first();
        if (await page.getByRole("button", { name: "Open navigation", exact: true }).count()) {
          await page.getByRole("button", { name: "Open navigation", exact: true }).click();
          await dialogButton.click();
        } else {
          const sidebar = page.locator("aside").first();
          await sidebar.getByText(label, { exact: true }).first().click();
        }
        await page.waitForTimeout(700);
      }
      await login(shots.role);
      await nav(shots.nav);
      await page.waitForTimeout(600);
      await page.screenshot({ path: `/tmp/render/${label}-1.png`, fullPage: false });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth + 1,
      );
      if (overflow) throw new Error(`horizontal overflow at ${width}px on ${label}-1`);
      for (const [name, action] of shots.extra ?? []) {
        await action(page);
        await page.waitForTimeout(600);
        await page.screenshot({ path: `/tmp/render/${label}-${name}.png`, fullPage: false });
        const over = await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth + 1,
        );
        if (over) throw new Error(`horizontal overflow at ${width}px on ${label}-${name}`);
      }
      console.log(`OK ${label}`);
    } catch (e) {
      failed = `${label}@${width}: ${e.message}`;
      console.error(failed);
      await page.close();
      throw e;
    }
    await page.close();
  }

  const coordinator = {
    role: "coordinator",
    nav: "Forms",
    extra: [
      ["2-answers", async (page) => {
        await page.getByRole("tab", { name: "Answers" }).click();
      }],
    ],
  };
  const student = {
    role: "student",
    nav: "Forms",
    extra: [
      ["2-supervisor", async (page) => {
        await page.getByRole("tab", { name: /From my supervisor/ }).click();
      }],
    ],
  };
  const supervisor = { role: "supervisor", nav: "Forms" };

  await shoot(390, "coordinator-forms-390", coordinator);
  await shoot(1440, "coordinator-forms-desktop", coordinator);
  await shoot(390, "student-forms-390", student);
  await shoot(1440, "student-forms-desktop", student);
  await shoot(390, "supervisor-forms-390", supervisor);
  await shoot(1440, "supervisor-forms-desktop", supervisor);

  await browser.close();
  await app.stop();
  if (errors.length) {
    console.error("page errors:", errors);
    process.exit(1);
  }
  console.log("ALL SCREENSHOTS OK");
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
