const { chromium } = require("playwright");
const { startServer } = require("./server-harness.cjs");
(async () => {
  const app = await startServer(3170);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  page.setDefaultTimeout(15000);
  // Fresh workspace + student via API for speed.
  const ctx = page.request;
  await ctx.post("/api/auth/coordinator-signup", {
    data: { name: "Probe Four", email: `probe4-${Date.now()}@example.test`, password: "Probetest7A" },
  });
  const link = await (
    await ctx.post("/api/registration-link", { data: { action: "rotate" } })
  ).json();
  const token = decodeURIComponent(link.url.split("token=")[1]);
  await ctx.post("/api/auth/registration", {
    data: {
      token,
      role: "student",
      name: "Probe Student",
      email: `probe4-student-${Date.now()}@example.test`,
      password: "Probetest7A",
      student: { studentNumber: "PROBE-1", course: "General" },
    },
  });
  // Coordinator creates + publishes + assigns a form.
  const cmd = (action, args) =>
    ctx.post("/api/portal", {
      data: { action, args, ids: Array.from({ length: 8 }, () => randomUUID()), requestId: randomUUID() },
    });
  const form = await cmd("createFormDocument", [
    { title: "Probe Eval", description: "", category: "evaluation" },
  ]);
  const fid = (await (await ctx.get("/api/portal")).json()).data.formDocuments.find(
    (f) => f.title === "Probe Eval",
  ).id;
  await cmd("addFormBlock", [fid, "fill-in"]);
  await cmd("publishFormDocument", [fid]);
  await cmd("assignForm", [{ formId: fid, target: "all_students" }]);
  // Student signs in through the browser.
  await page.goto(app.baseURL + "/");
  await page.waitForTimeout(500);
  const emails = await page.evaluate(async () =>
    (await (await fetch("/api/auth/session")).json()).demoAccounts?.length ?? 0,
  );
  console.log("demo accounts on login:", emails);
  await page.evaluate(async (token) => {
    await fetch("/api/auth/logout", { method: "POST" });
  }, token);
  const loginRes = await page.evaluate(async ({ email }) => {
    const r = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password: "Probetest7A",
      }),
    });
    return r.status;
  }, { email: page.__email });
  console.log("login page-side:", loginRes);
  await browser.close();
  await app.stop();
  process.exit(0);
})().catch((e) => {
  console.error("ERR", e.message);
  process.exit(1);
});
