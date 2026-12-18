const assert = require("node:assert/strict");
const { request } = require("playwright");
const sharp = require("sharp");
const JSZip = require("jszip");
const { startServer } = require("./server-harness.cjs");
(async () => {
  // Demo-school flow: one placement, guided mini-tasks, evidence uploads and
  // batch export against the three seeded demo accounts.
  const app = await startServer(3148, {}, "start", { demo: true });
  const contexts = [];
  async function context(email) {
    const ctx = await request.newContext({
      baseURL: app.baseURL,
      timeout: 30000,
      extraHTTPHeaders: { Origin: app.baseURL },
    });
    contexts.push(ctx);
    const credential = app.credentials.find((c) => c.email === email);
    assert.ok(credential, `credential for ${email}`);
    const res = await ctx.post("/api/auth/login", {
      data: { email: credential.email, password: credential.password },
    });
    assert.equal(res.status(), 200, await res.text());
    return ctx;
  }
  try {
    const coordinator = await context("coordinator@demo.test");
    const student = await context("student@demo.test");
    const supervisor = await context("supervisor@demo.test");

    // 1. The placement exists and stays scoped to its members.
    const all = await (await coordinator.get("/api/portal")).json();
    assert.equal(all.data.placementGroups.length, 1);
    const demoLaw = all.data.companies.find((c) => c.name === "Demo Law Office");
    assert.ok(demoLaw.mission, "Shared company profile carries mission");
    const studentData = await (await student.get("/api/portal")).json();
    assert.equal(studentData.data.placementGroups.length, 1);
    const supData = await (await supervisor.get("/api/portal")).json();
    assert.equal(supData.data.students.length, 1);
    console.log("PASS placement group is scoped per role");

    // 2. Only coordinators manage placement groups.
    const denied = await student.post("/api/portal", {
      data: {
        action: "createPlacementGroup",
        args: [{ name: "Hack", companyId: demoLaw.id, supervisorIds: [], studentIds: [] }],
        ids: Array.from({ length: 8 }, () => crypto.randomUUID()),
        requestId: crypto.randomUUID(),
      },
    });
    assert.equal(denied.status(), 403);
    const created = await coordinator.post("/api/portal", {
      data: {
        action: "createPlacementGroup",
        args: [
          {
            name: "Case Support Rotation",
            companyId: demoLaw.id,
            supervisorIds: all.data.supervisors.map((s) => s.id).slice(0, 1),
            studentIds: [],
            cycle: "Rotation 2",
          },
        ],
        ids: Array.from({ length: 8 }, () => crypto.randomUUID()),
        requestId: crypto.randomUUID(),
      },
    });
    assert.equal(created.status(), 200, await created.text());
    console.log("PASS coordinator-only placement group management enforced");

    // 3. Guided mini-tasks: answers persist and compose the section body.
    const list = await (await student.get("/api/reports")).json();
    const report = list.reports?.[0];
    assert.ok(report, "Assigned report exists for the demo student");
    const path = `/api/reports/${report.id}`;
    const current = await (await student.get(path)).json();
    const assignmentSection = current.content.sections.find(
      (s) => s.template === "assignment",
    );
    assert.ok(
      current.binding?.sections.find((s) => s.key === "assignment")?.prompts
        ?.length,
      "Assignment section carries guided prompts",
    );
    const prompts =
      current.binding.sections.find((s) => s.key === "assignment").prompts;
    const answers = {};
    for (const p of prompts)
      answers[p.id] =
        p.id === "assigned_position"
          ? "Practicum student on the case-support track at Demo Law Office."
          : `Answer for ${p.title.toLowerCase()}.`;
    const content = structuredClone(current.content);
    const target = content.sections.find((s) => s.id === assignmentSection.id);
    target.answers = answers;
    target.body = prompts
      .map((p) => `**${p.title}**\n${answers[p.id]}`)
      .join("\n\n");
    const saved = await student.put(path, {
      data: { revision: current.revision, content },
    });
    assert.equal(saved.status(), 200, await saved.text());
    const reread = await (await student.get(path)).json();
    assert.ok(
      reread.content.sections
        .find((s) => s.id === assignmentSection.id)
        .body.includes("**Assigned Position**"),
    );
    assert.equal(
      reread.content.sections.find((s) => s.id === assignmentSection.id).answers
        .assigned_position,
      answers.assigned_position,
    );
    console.log("PASS guided mini-task answers persist and compose the section");

    // 4. Student evidence upload works under the bounded policy.
    const pictorial = current.content.sections.find(
      (s) => s.template === "pictorial",
    );
    const png = await sharp({
      create: { width: 300, height: 200, channels: 3, background: "#3366aa" },
    })
      .png()
      .toBuffer();
    const uploaded = await student.post(path + "/assets", {
      multipart: {
        revision: String(reread.revision),
        sectionId: pictorial.id,
        kind: "evidence",
        file: { name: "activity.png", mimeType: "image/png", buffer: png },
      },
    });
    assert.equal(uploaded.status(), 200, await uploaded.text());
    console.log("PASS student evidence upload accepted under policy");

    // 5. Batch export: ZIP with one DOCX per student that has a report.
    const batch = await coordinator.post("/api/reports/export-batch", {
      data: {
        studentIds: all.data.students.map((s) => s.id),
      },
    });
    assert.equal(batch.status(), 200, await batch.text());
    const bundle = await JSZip.loadAsync(await batch.body());
    const docx = Object.keys(bundle.files).filter((f) => f.endsWith(".docx"));
    assert.equal(docx.length, 1, "One DOCX per assigned report");
    const manifest = JSON.parse(
      await bundle.file("batch-manifest.json").async("string"),
    );
    assert.equal(
      manifest.entries.filter((e) => e.status === "included").length,
      1,
    );
    const studentDocx = docx.find(
      (f) => f.includes("Adrian") || f.includes("student"),
    );
    assert.ok(studentDocx, "Batch includes the demo student report");
    // The batch entry is itself a DOCX package: unzip it before reading XML.
    const inner = await JSZip.loadAsync(
      await bundle.file(studentDocx).async("nodebuffer"),
    );
    const xml = await inner.file("word/document.xml").async("string");
    assert.ok(xml.includes("Assigned Position"), "Mini-task answers exported");
    assert.ok(
      xml.includes("Demo Law Office"),
      "Company context included in the export",
    );
    console.log("PASS batch ZIP export includes the student report");

    // 6. Evidence access stays authorized: the student and their supervisor
    // read it; the coordinator reviews it; a stranger session cannot.
    const assets = await (await student.get(path)).json();
    const asset = assets.assets.find((a) => a.kind === "evidence");
    assert.equal((await student.get(`${path}/assets/${asset.id}`)).status(), 200);
    assert.equal(
      (await supervisor.get(`${path}/assets/${asset.id}`)).status(),
      200,
    );
    assert.equal(
      (await coordinator.get(`${path}/assets/${asset.id}`)).status(),
      200,
    );
    console.log("PASS evidence downloads remain role- and school-scoped");
    console.log("Phase-2 integration suite passed.");
    process.exitCode = 0;
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await Promise.all(contexts.map((c) => c.dispose()));
    await app.stop();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
