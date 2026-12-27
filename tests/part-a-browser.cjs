/** PART A browser evidence (390px): join-confirm screen for a signed-in
 * student, "Already registered? Sign in" bar for signed-out visitors,
 * supervisor pending badge, coordinator localhost warning. */
const { chromium } = require("playwright");
const { randomUUID } = require("node:crypto");
const { request } = require("playwright");
const { startServer } = require("./server-harness.cjs");

(async () => {
  const app = await startServer(3202);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 900 },
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  fs_mkdir();
  function fs_mkdir() {
    require("node:fs").mkdirSync("/tmp/render", { recursive: true });
  }
  const shot = (n) => `/tmp/render/parta-390-${n}.png`;
  const step = async (name, fn) => {
    await fn();
    await page.waitForTimeout(600);
    await page.screenshot({ path: shot(name) });
    console.log(`OK parta:${name}`);
  };

  // API: coordinator + supervisor + code.
  const api = await request.newContext({
    baseURL: app.baseURL,
    extraHTTPHeaders: { Origin: app.baseURL },
  });
  const stamp = Date.now();
  await api.post("/api/auth/coordinator-signup", {
    data: { name: "A Browser Coord", email: `ab-coord-${stamp}@example.test`, password: "Aparttest7A" },
  });
  const link = await (
    await api.post("/api/registration-link", { data: { action: "rotate" } })
  ).json();
  const token = decodeURIComponent(link.url.split("token=")[1]);
  const supEmail = `ab-sup-${stamp}@example.test`;
  await api.post("/api/auth/registration", {
    data: {
      token,
      role: "supervisor",
      name: "A Browser Sup",
      email: supEmail,
      password: "Aparttest7A",
      supervisor: { companyName: "A Browser Corp", companyAddress: "9 Link St, Sample City, Metro Manila" },
    },
  });
  const portal = await (await api.get("/api/portal")).json();
  const supProfile = portal.data.supervisors.find((s) => s.email === supEmail);
  await api.post("/api/portal", {
    data: {
      action: "setAccountStatus",
      args: ["supervisor", supProfile.id, "active"],
      ids: Array.from({ length: 8 }, () => randomUUID()),
      requestId: randomUUID(),
    },
  });
  // Course list must be saved while the coordinator session is still live.
  const courseSave = await api.post("/api/portal", {
    data: {
      action: "updateSchoolIdentity",
      args: [{ courses: ["BS Information Technology"] }],
      ids: Array.from({ length: 8 }, () => randomUUID()),
      requestId: randomUUID(),
    },
  });
  console.log("COURSE SAVE:", courseSave.status());
  await api.post("/api/auth/login", {
    data: { email: supEmail, password: "Aparttest7A" },
  });
  // The student registration form requires a course — give the list one.
  const invite = await (await api.get("/api/supervisor-invite")).json();
  const supUrl = new URL(invite.url);
  const code = supUrl.searchParams.get("supervisor");
  const localUrl = `${app.baseURL}/register?supervisor=${code}`;

  try {
    // 1. Signed-out visitor sees the "Already registered?" bar + form.
    await page.goto(localUrl);
    await page.waitForTimeout(800);
    await step("1-signed-out-join-bar", async () => {
      await page.getByText("Already registered?").waitFor();
    });

    // 2. Register a student through the form (auto-request on submit).
    await page.locator("#reg-name").fill("A Browser Student");
    await page.locator("#reg-email").fill(`ab-student-${stamp}@example.test`);
    await page.locator("#reg-number").fill("AB-1");
    await page
      .locator("#reg-course")
      .selectOption("BS Information Technology");
    await page.locator("#reg-password").fill("Aparttest7A");
    await page.locator("#reg-confirm").fill("Aparttest7A");
    await page.getByRole("button", { name: /Create my student account/ }).click();
    await page.waitForTimeout(1500);
    await step("2-registered-auto-request", async () => {});

    // 3. Signed-in student revisits the link → "Join <name>?" one button.
    await page.evaluate(async () => {
      await fetch("/api/auth/logout", { method: "POST" });
    });
    await page.goto(app.baseURL + "/");
    await page.waitForTimeout(600);
    page.on("request", (req) => {
      if (req.url().includes("/api/auth/login"))
        console.log("LOGIN PAYLOAD:", req.postData());
    });
    page.on("response", async (res) => {
      if (res.url().includes("/api/auth/login") || res.url().includes("/api/auth/session"))
        console.log("AUTH:", res.request().method(), res.status(), res.url().split("/api/")[1]);
    });
    const err = await page.locator('[role="alert"]').first().textContent().catch(() => "");
    console.log("FORM ERROR:", err);
    await page
      .locator("input[type=email], input#email, input[name=email]")
      .first()
      .fill(`ab-student-${stamp}@example.test`);
    await page.locator("input[type=password]").first().fill("Aparttest7A");
    await page.getByRole("button", { name: /Sign in/ }).click();
    await page.waitForTimeout(1800);
    const sess = await page.evaluate(async () => {
      const r = await fetch("/api/auth/session");
      const b = await r.json();
      return JSON.stringify({ user: b.currentUser?.email ?? null, demo: (b.demoAccounts ?? []).length });
    });
    console.log("SESSION AFTER LOGIN:", sess);
    await page.goto(localUrl);
    page.on("response", async (res) => {
      if (res.url().includes("supervisor=")) {
        console.log("REG GET:", res.status(), (await res.text()).slice(0, 140));
      }
    });
    await page.waitForTimeout(900);
    await step("3-join-confirm-screen", async () => {
      await page.getByRole("heading", { name: /Join A Browser Sup/ }).waitFor();
      await page.getByRole("button", { name: "Send my join request" }).waitFor();
    });

    // 4. One tap joins.
    await page.getByRole("button", { name: "Send my join request" }).click();
    await page.waitForTimeout(1200);
    await step("4-join-request-sent", async () => {});

    // 5. Supervisor signs in → pending badge on Student Requests.
    await page.goto(app.baseURL + "/");
    await page.waitForTimeout(500);
    await page.evaluate(async () => {
      await fetch("/api/auth/logout", { method: "POST" });
    });
    await page.goto(app.baseURL + "/");
    await page.waitForTimeout(600);
    await page.locator("input[type=email], input#email, input[name=email]").first().fill(supEmail);
    await page.locator("input[type=password]").first().fill("Aparttest7A");
    await page.getByRole("button", { name: /Sign in/ }).click();
    await page.waitForTimeout(1800);
    await step("5-supervisor-home-badge", async () => {
      await page.getByRole("button", { name: "Open navigation", exact: true }).click();
      await page.waitForTimeout(600);
      // The drawer's Student Requests item shows the pending badge.
      const drawer = page.getByRole("dialog");
      await drawer.getByText("Student Requests").waitFor();
      await page.screenshot({ path: shot("6-badge-in-drawer") });
      console.log("OK parta:6-badge-in-drawer");
      await page.keyboard.press("Escape").catch(() => {});
    });

    // 6. Coordinator localhost warning (APP_ORIGIN unset here).
    await page.evaluate(async () => {
      await fetch("/api/auth/logout", { method: "POST" });
    });
    await page.goto(app.baseURL + "/");
    await page.waitForTimeout(600);
    const coordEmail = `ab-coord-${stamp}@example.test`;
    await page.locator("input[type=email], input#email, input[name=email]").first().fill(coordEmail);
    await page.locator("input[type=password]").first().fill("Aparttest7A");
    await page.getByRole("button", { name: /Sign in/ }).click();
    await page.waitForTimeout(1800);
    const hamburger = page.getByRole("button", { name: "Open navigation", exact: true });
    if (await hamburger.count()) {
      await hamburger.click();
      await page.waitForTimeout(500);
      await page.getByRole("dialog").getByRole("button", { name: /^Accounts(?: |$)/ }).first().click();
      await page.waitForTimeout(600);
    }
    await page.getByRole("button", { name: "Invite people" }).click();
    await page.waitForTimeout(1200);
    await step("7-localhost-warning", async () => {
      await page.getByText(/Warning: this link points to this machine/).waitFor();
    });

    await browser.close();
    await app.stop();
    console.log("PART A BROWSER EVIDENCE COMPLETE");
    process.exit(0);
  } catch (e) {
    console.error("PARTA BROWSER FAILED:", e.message);
    await page.screenshot({ path: shot("failure") }).catch(() => {});
    await browser.close().catch(() => {});
    await app.stop().catch(() => {});
    process.exit(1);
  }
})();
