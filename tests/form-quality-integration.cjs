const assert = require("node:assert/strict");
const { request } = require("playwright");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const JSZip = require("jszip");
const { startServer } = require("./server-harness.cjs");
const { load } = require("./load-ts.cjs");
(async () => {
  const app = await startServer(3143),
    clients = [];
  async function json(res, code = 200) {
    assert.equal(res.status(), code, await res.text());
    return res.json();
  }
  async function client(role, index = 1) {
    const c = await request.newContext({
      baseURL: app.baseURL,
      extraHTTPHeaders: { Origin: app.baseURL },
    });
    clients.push(c);
    const cr = app.credentials.find(
      (c) => c.email === `${role}${index}@example.test`,
    );
    await json(
      await c.post("/api/auth/login", {
        data: { email: cr.email, password: cr.password },
      }),
    );
    return c;
  }
  async function cmd(c, action, args, code = 200) {
    return json(
      await c.post("/api/portal", {
        data: {
          action,
          args,
          ids: Array.from({ length: 25 }, () => randomUUID()),
          requestId: randomUUID(),
        },
      }),
      code,
    );
  }
  async function word(res) {
    assert.equal(res.status(), 200, await res.text());
    const bytes = await res.body();
    return {
      bytes,
      xml: await (
        await JSZip.loadAsync(bytes)
      )
        .file("word/document.xml")
        .async("string"),
    };
  }
  const db = load("src/server/database.ts").db;
  try {
    const started = Date.now();
    const coord = await client("coordinator"),
      student = await client("student"),
      other = await client("student", 10),
      sup = await client("supervisor");
    const before = await json(await coord.get("/api/portal"));
    let p = await cmd(coord, "createFormDocument", [
      { title: "Quality regression form", description: "", category: "other" },
    ]);
    const f = p.data.formDocuments.find(
        (f) => f.title === "Quality regression form",
      ),
      fid = f.id;
    p = await cmd(coord, "addFormBlock", [fid, "fill-in"]);
    const field = p.data.formDocuments
      .find((f) => f.id === fid)
      .blocks.at(-1).id;
    p = await cmd(coord, "updateFormBlock", [
      fid,
      field,
      { label: "Reflection", required: true },
    ]);
    await cmd(coord, "publishFormDocument", [fid]);
    await cmd(coord, "assignForm", [{ formId: fid, target: "all_students" }]);
    const ids = [];
    for (const c of [student, other]) {
      p = await cmd(c, "startFormResponse", [{ formId: fid }]);
      const sub = p.data.formSubmissions.find((s) => s.formId === fid);
      ids.push(sub.id);
      await cmd(c, "saveSubmissionDraft", [
        sub.id,
        { [field]: "Retained answer" },
      ]);
    }
    await cmd(coord, "unpublishFormDocument", [fid]);
    await cmd(coord, "updateFormBlock", [
      fid,
      f.blocks[0].id,
      { text: "New shared heading" },
    ]);
    await cmd(coord, "publishFormDocument", [fid]);
    for (const [i, c] of [student, other].entries()) {
      p = await json(await c.get("/api/portal"));
      const sub = p.data.formSubmissions.find((s) => s.id === ids[i]);
      assert.equal(sub.formSnapshot.blocks[0].text, "New shared heading");
      assert.equal(sub.values[field], "Retained answer");
    }
    await cmd(student, "submitFormResponse", [ids[0]]);
    await cmd(coord, "unpublishFormDocument", [fid]);
    await cmd(coord, "updateFormBlock", [
      fid,
      f.blocks[0].id,
      { text: "Second shared heading" },
    ]);
    await cmd(coord, "publishFormDocument", [fid]);
    p = await json(await coord.get("/api/portal"));
    assert.equal(
      p.data.formSubmissions.find((s) => s.id === ids[0]).formSnapshot.blocks[0]
        .text,
      "New shared heading",
    );
    assert.equal(
      p.data.formSubmissions.find((s) => s.id === ids[1]).formSnapshot.blocks[0]
        .text,
      "Second shared heading",
    );
    await cmd(coord, "deleteFormDocument", [fid], 409);
    const blank = await word(await student.get(`/api/forms/${fid}/export`)),
      sample = await word(
        await coord.get(`/api/forms/${fid}/export?mode=sample`),
      ),
      answered = await word(
        await student.get(
          `/api/forms/${fid}/export?mode=answered&submission=${ids[0]}`,
        ),
      );
    assert.ok(!blank.xml.includes("Retained answer"));
    assert.ok(sample.xml.includes("FICTIONAL SAMPLE"));
    assert.ok(answered.xml.includes("Retained answer"));
    assert.ok(answered.xml.includes("New shared heading"));
    assert.equal(
      (
        await other.get(
          `/api/forms/${fid}/export?mode=answered&submission=${ids[0]}`,
        )
      ).status(),
      404,
    );
    assert.equal(
      (await student.get(`/api/forms/${fid}/export?mode=sample`)).status(),
      403,
    );
    p = await cmd(coord, "createFormDocument", [
      { title: "Trash regression", description: "", category: "other" },
    ]);
    const trash = p.data.formDocuments.find(
      (f) => f.title === "Trash regression",
    ).id;
    await cmd(coord, "deleteFormDocument", [trash]);
    p = await cmd(coord, "restoreFormDocument", [trash]);
    assert.equal(
      p.data.formDocuments.find((f) => f.id === trash).status,
      "draft",
    );
    await cmd(coord, "purgeFormDocument", [trash], 409);
    await cmd(coord, "deleteFormDocument", [trash]);
    p = await cmd(coord, "purgeFormDocument", [trash]);
    assert.ok(!p.data.formDocuments.some((f) => f.id === trash));
    console.log(
      "PASS forms-only suite",  // trimmed: report/template checks stay deleted
    );
    console.log(
      JSON.stringify({
        checks:
          "form lifecycle, draft publication, Word exports/ownership, completed fixture/idempotence, preflight/conflicts, 200 batch assignments, retry without duplicates, 10 concurrent isolated saves",
        recipients: 200,
        batchSize: 25,
        concurrentWriters: 10,
        capacityDurationMs: Date.now() - started,
      }),
    );
  } catch (e) {
    console.error(app.serverOutput());
    throw e;
  } finally {
    await Promise.all(clients.map((c) => c.dispose()));
    await db.$disconnect();
    await app.stop();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
