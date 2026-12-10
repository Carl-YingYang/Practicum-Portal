const assert = require("node:assert/strict");
const { request } = require("playwright");
const sharp = require("sharp");
const JSZip = require("jszip");
const { startServer } = require("./server-harness.cjs");
(async () => {
  // Phase-2: multi-student placement groups, shared projects with per-student
  // contributions, guided mini-tasks, evidence uploads and batch export.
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
    const coordinator = await context("coordinator.demo@example.test");
    const cs01 = await context("student.cs01@example.test");
    const educ01 = await context("student.educ01@example.test");
    const supTech = await context("supervisor.tech@example.test");

    // 1. Placement groups and shared projects exist; scoping separates them.
    const all = await (await coordinator.get("/api/portal")).json();
    assert.equal(all.data.placementGroups.length, 2);
    assert.equal(all.data.sharedProjects.length, 2);
    const northstar = all.data.companies.find((c) => c.name === "Northstar Digital Services");
    assert.ok(northstar.mission, "Shared company profile carries mission");
    const cs01Data = await (await cs01.get("/api/portal")).json();
    assert.equal(cs01Data.data.placementGroups.length, 1);
    assert.equal(cs01Data.data.sharedProjects.length, 1);
    const cs01Project = cs01Data.data.sharedProjects[0];
    assert.equal(cs01Project.contributions.length, 1);
    assert.match(cs01Project.contributions[0].role, /Interface and dashboard/);
    const educData = await (await educ01.get("/api/portal")).json();
    assert.equal(educData.data.sharedProjects[0].title, "Reading Readiness Materials Development");
    const supData = await (await supTech.get("/api/portal")).json();
    assert.equal(supData.data.sharedProjects[0].contributions.length, 3);
    console.log("PASS placement groups and shared projects are scoped per role");

    // 2. Only coordinators manage placement groups.
    const groupId = all.data.placementGroups[0].id;
    const denied = await cs01.post("/api/portal", {
      data: {
        action: "createPlacementGroup",
        args: [{ name: "Hack", companyId: northstar.id, supervisorIds: [], studentIds: [] }],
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
            name: "Northstar QA Rotation",
            companyId: northstar.id,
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
    const list = await (await cs01.get("/api/reports")).json();
    const report = list.reports?.[0];
    assert.ok(report, "Assigned report exists for cs01");
    const path = `/api/reports/${report.id}`;
    const current = await (await cs01.get(path)).json();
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
          ? "Frontend development intern on the operations portal squad."
          : `Answer for ${p.title.toLowerCase()}.`;
    const content = structuredClone(current.content);
    const target = content.sections.find((s) => s.id === assignmentSection.id);
    target.answers = answers;
    target.body = prompts
      .map((p) => `**${p.title}**\n${answers[p.id]}`)
      .join("\n\n");
    const saved = await cs01.put(path, {
      data: { revision: current.revision, content },
    });
    assert.equal(saved.status(), 200, await saved.text());
    const reread = await (await cs01.get(path)).json();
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
    const uploaded = await cs01.post(path + "/assets", {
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
    assert.equal(docx.length, 4, "One DOCX per assigned report");
    const manifest = JSON.parse(
      await bundle.file("batch-manifest.json").async("string"),
    );
    assert.equal(
      manifest.entries.filter((e) => e.status === "included").length,
      4,
    );
    const cs01Docx = docx.find((f) => f.includes("DEMO_Dana_Cruz") || f.includes("Dana"));
    assert.ok(cs01Docx, "Batch includes the cs01 report");
    // The batch entry is itself a DOCX package: unzip it before reading XML.
    const inner = await JSZip.loadAsync(
      await bundle.file(cs01Docx).async("nodebuffer"),
    );
    const xml = await inner.file("word/document.xml").async("string");
    assert.ok(xml.includes("Assigned Position"), "Mini-task answers exported");
    assert.ok(
      xml.includes("Internal Operations Portal Improvement"),
      "Shared project context included",
    );
    assert.ok(
      !xml.includes("Database and data-management"),
      "Other students' contributions are not copied",
    );
    console.log("PASS batch ZIP export keeps shared and individual content separate");

    // 6. Evidence access stays authorized.
    const assets = await (await cs01.get(path)).json();
    const asset = assets.assets.find((a) => a.kind === "evidence");
    assert.equal((await cs01.get(`${path}/assets/${asset.id}`)).status(), 200);
    assert.equal((await educ01.get(`${path}/assets/${asset.id}`)).status(), 403);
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
