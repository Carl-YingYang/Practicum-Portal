const { randomUUID } = require("node:crypto");
const { request } = require("playwright");
const { startServer } = require("./server-harness.cjs");
(async () => {
  const app = await startServer(3169);
  const ctx = await request.newContext({
    baseURL: app.baseURL,
    extraHTTPHeaders: { Origin: app.baseURL },
  });
  // Coordinator signs up, invites a supervisor, approves them.
  await ctx.post("/api/auth/coordinator-signup", {
    data: { name: "Probe Three", email: `probe3-${Date.now()}@example.test`, password: "Probetest7A" },
  });
  const link = await (
    await ctx.post("/api/registration-link", { data: { action: "rotate" } })
  ).json();
  const token = decodeURIComponent(link.url.split("token=")[1]);
  const email = `probe3-sup-${Date.now()}@example.test`;
  const reg = await ctx.post("/api/auth/registration", {
    data: {
      token,
      role: "supervisor",
      name: "Probe Sup",
      email,
      password: "Probetest7A",
      supervisor: {
        companyName: "Probe Corp",
        companyAddress: "1 Probe St, Sample City",
      },
    },
  });
  console.log("REG", reg.status());
  const accounts = await (
    await ctx.get("/api/portal")
  ).json();
  const pending = accounts.data.supervisors.find((s) => s.email === email);
  console.log("SUP PROFILE", pending?.id, pending?.accountStatus);
  const approve = await ctx.post("/api/portal", {
    data: {
      action: "setAccountStatus",
      args: ["supervisor", pending.id, "active"],
      ids: Array.from({ length: 8 }, () => randomUUID()),
      requestId: randomUUID(),
    },
  });
  console.log("APPROVE", approve.status(), (await approve.text()).slice(0, 80));
  // Log in as the supervisor.
  const supCtx = await request.newContext({
    baseURL: app.baseURL,
    extraHTTPHeaders: { Origin: app.baseURL },
  });
  const login = await supCtx.post("/api/auth/login", {
    data: { email, password: "Probetest7A" },
  });
  console.log("LOGIN", login.status());
  const invite = await supCtx.get("/api/supervisor-invite");
  console.log("INVITE", invite.status(), (await invite.text()).slice(0, 140));
  await app.stop();
  process.exit(0);
})().catch((e) => {
  console.error("ERR", e.message);
  process.exit(1);
});
