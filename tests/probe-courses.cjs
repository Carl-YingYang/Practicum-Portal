const { randomUUID } = require("node:crypto");
const { request } = require("playwright");
const { startServer } = require("./server-harness.cjs");
(async () => {
  const app = await startServer(3168);
  const ctx = await request.newContext({
    baseURL: app.baseURL,
    extraHTTPHeaders: { Origin: app.baseURL },
  });
  await ctx.post("/api/auth/coordinator-signup", {
    data: { name: "Probe Two", email: `probe2-${Date.now()}@example.test`, password: "Probetest7A" },
  });
  const cmd = (action, args) =>
    ctx.post("/api/portal", {
      data: { action, args, ids: Array.from({ length: 8 }, () => randomUUID()), requestId: randomUUID() },
    });
  const save = await cmd("updateSchoolIdentity", [
    { courses: ["BS Information Technology"], tagline: "Probe tagline" },
  ]);
  console.log("SAVE", save.status(), (await save.text()).slice(0, 140));
  const portal = await (await ctx.get("/api/portal")).json();
  console.log(
    "COURSES",
    JSON.stringify(portal.data.schoolIdentity.courses),
    "TAGLINE",
    portal.data.schoolIdentity.tagline,
  );
  await app.stop();
  process.exit(0);
})().catch((e) => {
  console.error("ERR", e.message);
  process.exit(1);
});
