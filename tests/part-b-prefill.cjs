/** PART B — downloads are pre-filled with what the system already knows,
 * and answer screens auto-fill identity fields. Failing test first: a
 * student's blank Word download currently contains NONE of their identity. */
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const JSZip = require("jszip");
const { request } = require("playwright");
const { startServer } = require("./server-harness.cjs");

(async () => {
  const app = await startServer(3204);
  const stamp = Date.now();
  const cmd = async (ctx, action, args) => {
    const res = await ctx.post("/api/portal", {
      data: {
        action,
        args,
        ids: Array.from({ length: 8 }, () => randomUUID()),
        requestId: randomUUID(),
      },
    });
    assert.equal(res.status(), 200, `${action}: ${await res.text()}`);
    return res;
  };
  const contexts = [];
  const anon = async () => {
    const ctx = await request.newContext({
      baseURL: app.baseURL,
      timeout: 30000,
      extraHTTPHeaders: { Origin: app.baseURL },
    });
    contexts.push(ctx);
    return ctx;
  };
  try {
    // Coordinator workspace with courses; supervisor; student with placement.
    const coord = await anon();
    await coord.post("/api/auth/coordinator-signup", {
      data: { name: "B Coord", email: `b-coord-${stamp}@example.test`, password: "Bparttest7" },
    });
    await cmd(coord, "updateSchoolIdentity", [
      { courses: ["BS Information Technology"], defaultSchoolYear: "2026-2027 1st", defaultRequiredHours: 500 },
    ]);
    const link = await (
      await coord.post("/api/registration-link", { data: { action: "rotate" } })
    ).json();
    const token = decodeURIComponent(link.url.split("token=")[1]);
    const supEmail = `b-sup-${stamp}@example.test`;
    await anon().then((c) =>
      c.post("/api/auth/registration", {
        data: {
          token, role: "supervisor", name: "B Sup", email: supEmail,
          password: "Bparttest7",
          supervisor: { companyName: "B Part Logistics", companyAddress: "7 B Part Rd, Sample City, Metro Manila", title: "Ops Lead" },
        },
      }),
    );
    const portal0 = await (await coord.get("/api/portal")).json();
    const supProfile = portal0.data.supervisors.find((s) => s.email === supEmail);
    await cmd(coord, "setAccountStatus", ["supervisor", supProfile.id, "active"]);
    const studentEmail = `b-student-${stamp}@example.test`;
    await anon().then((c) =>
      c.post("/api/auth/registration", {
        data: {
          token, role: "student", name: "Bea Santos", email: studentEmail,
          password: "Bparttest7",
          student: { studentNumber: "B-2026-001", course: "BS Information Technology", section: "BSIT 3-1" },
          supervisorCode: undefined,
        },
      }),
    );
    const portal1 = await (await coord.get("/api/portal")).json();
    const student = portal1.data.students.find((s) => s.email === studentEmail);
    // Place the student with the supervisor (company flows from the placement).
    await cmd(coord, "updateStudent", [student.id, { supervisorId: supProfile.id, companyId: supProfile.companyId }]);

    // Publish a form with info-field + fill-in blocks, assigned to students.
    await cmd(coord, "createFormDocument", [
      { title: "B Prefill Form", description: "", category: "evaluation" },
    ]);
    const formDoc = (await (await coord.get("/api/portal")).json()).data.formDocuments.find(
      (f) => f.title === "B Prefill Form",
    );
    // One block with an EXPLICIT autoFill key (builder dropdown)…
    await cmd(coord, "addFormBlock", [formDoc.id, "info-field"]);
    await cmd(coord, "addFormBlock", [formDoc.id, "fill-in"]);
    // …and several with only labels, exercising the matching fallback.
    for (const label of [
      "Student No.",
      "Course",
      "Section",
      "School Year",
      "Company Name",
      "Company Address",
      "Immediate Supervisor",
      "Position of Supervisor",
    ]) {
      await cmd(coord, "addFormBlock", [formDoc.id, "info-field"]);
    }
    const withBlocks = (await (await coord.get("/api/portal")).json()).data.formDocuments.find(
      (f) => f.id === formDoc.id,
    );
    const infoBlock = withBlocks.blocks.find((b) => b.type === "info-field");
    const fillBlock = withBlocks.blocks.find((b) => b.type === "fill-in");
    await cmd(coord, "updateFormBlock", [
      formDoc.id,
      infoBlock.id,
      { label: "Student Name", autoFill: "studentName" },
    ]);
    await cmd(coord, "updateFormBlock", [
      formDoc.id,
      fillBlock.id,
      { label: "Weekly Narrative" },
    ]);
    const labels = [
      "Student No.", "Course", "Section", "School Year", "Company Name",
      "Company Address", "Immediate Supervisor", "Position of Supervisor",
    ];
    const labelBlocks = withBlocks.blocks.filter(
      (b) => b.type === "info-field" && b.id !== infoBlock.id,
    );
    for (let i = 0; i < labels.length; i++) {
      await cmd(coord, "updateFormBlock", [
        formDoc.id,
        labelBlocks[i].id,
        { label: labels[i] },
      ]);
    }
    await cmd(coord, "publishFormDocument", [formDoc.id]);
    await cmd(coord, "assignForm", [{ formId: formDoc.id, target: "all_students" }]);

    // Student signs in and downloads the BLANK Word file.
    const studentCtx = await anon();
    const login = await studentCtx.post("/api/auth/login", {
      data: { email: studentEmail, password: "Bparttest7" },
    });
    assert.equal(login.status(), 200, await login.text());
    const download = await studentCtx.get(`/api/forms/${formDoc.id}/export?mode=blank`);
    assert.equal(download.status(), 200, await download.text());
    const zip = await JSZip.loadAsync(await download.body());
    const docXml = await zip.file("word/document.xml").async("string");
    const text = docXml.replace(/<[^>]+>/g, "");

    // B1: identity is pre-filled; only real answers are blank.
    assert.ok(text.includes("Bea Santos"), "B1 FAILED: student name missing in blank download");
    assert.ok(text.includes("B-2026-001"), "B1 FAILED: student number missing");
    assert.ok(text.includes("BS Information Technology"), "B1 FAILED: course missing");
    assert.ok(text.includes("2026-2027 1st"), "B1 FAILED: school year missing");
    assert.ok(text.includes("B Part Logistics"), "B1 FAILED: company name missing");
    assert.ok(text.includes("B Sup"), "B1 FAILED: supervisor name missing");
    assert.ok(text.includes("Ops Lead"), "B1 FAILED: supervisor title missing");
    // The fill-in paragraph renders as "Weekly Narrative: <empty>", so the
    // next field's label follows immediately when the answer is blank.
    assert.ok(
      text.includes("Weekly Narrative: Student No.") ||
        text.includes("Weekly Narrative: ") === false ||
        /Weekly Narrative: \s*"/.test(text),
      "B1 FAILED: real answer fields must stay blank",
    );
    console.log("PASS B1 blank download pre-filled with identity");

    // B3: the builder accepted an explicit autoFill key on the block.
    const saved = (await (await coord.get("/api/portal")).json()).data.formDocuments.find(
      (f) => f.id === formDoc.id,
    );
    const savedInfoBlock = saved.blocks.find((b) => b.label === "Student Name");
    assert.equal(savedInfoBlock.autoFill, "studentName", "B3 FAILED: autoFill key not saved on the block");
    console.log("PASS B3 builder saves 'Fill automatically with:' choice");

    console.log("ALL PART-B SERVER TESTS PASSED");
  } finally {
    await Promise.all(contexts.map((c) => c.dispose?.()));
    await app.stop();
  }
  process.exit(0);
})().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
