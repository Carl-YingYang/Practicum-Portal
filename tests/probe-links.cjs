const { request } = require("playwright");
const { startServer } = require("./server-harness.cjs");
(async () => {
  const app = await startServer(3166);
  const ctx = await request.newContext({
    baseURL: app.baseURL,
    extraHTTPHeaders: { Origin: app.baseURL },
  });
  const signup = await ctx.post("/api/auth/coordinator-signup", {
    data: { name: "Link Test", email: "linktest2@example.test", password: "Linktest7A" },
  });
  console.log("SIGNUP", signup.status());
  const links = await ctx.get("/api/school-links");
  console.log("LINK", links.status(), (await links.text()).slice(0, 200));
  await app.stop();
  process.exit(0);
})().catch((e) => {
  console.error("ERR", e.message);
  process.exit(1);
});
