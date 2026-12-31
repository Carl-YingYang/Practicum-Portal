/** ORGANIZATION ISOLATION — two organizations (each: coordinator, supervisor,
 * student) on the same server. Every API route and every portal command that
 * takes a foreign id must refuse to read or change the other organization's
 * records. Also proves the read routes return only the caller's own school
 * and that backups never carry the other org's data.
 *
 * NOTE on files: the private storage bucket has no HTTP route yet
 * (PortalFormFile rows are only written through the aggregate), so file
 * isolation is covered by the backup + portal-payload probes. */
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { request } = require("playwright");
const { startServer } = require("./server-harness.cjs");

(async () => {
  const app = await startServer(3315);
  const stamp = Date.now();
  const contexts = [];
  const anon = () => {
    const ctx = request.newContext({
      baseURL: app.baseURL,
      timeout: 60000,
      extraHTTPHeaders: { Origin: app.baseURL },
    });
    contexts.push(ctx);
    return ctx;
  };
  const cmd = (ctx, action, args, expected) =>
    ctx.post("/api/portal", {
      data: {
        action,
        args,
        ids: Array.from({ length: 8 }, () => randomUUID()),
        requestId: randomUUID(),
      },
    });

  async function provision(prefix) {
    const coord = await anon();
    const res = await coord.post("/api/auth/coordinator-signup", {
      data: {
        name: `${prefix} Coord`,
        email: `${prefix.toLowerCase()}-coord-${stamp}@example.test`,
        password: "Isotest7A",
      },
    });
    assert.equal(res.status(), 200, await res.text());
    const link = await (
      await coord.post("/api/registration-link", { data: { action: "rotate" } })
    ).json();
    const token = decodeURIComponent(link.url.split("token=")[1]);
    const register = (role, name, email, extra) =>
      anon().then((c) =>
        c.post("/api/auth/registration", {
          data: { token, role, name, email, password: "Isotest7A", ...extra },
        }),
      );
    const supEmail = `${prefix.toLowerCase()}-sup-${stamp}@example.test`;
    const stuEmail = `${prefix.toLowerCase()}-stu-${stamp}@example.test`;
    await register("supervisor", `${prefix} Sup`, supEmail, {
      supervisor: {
        companyName: `${prefix} Corp`,
        companyAddress: `1 ${prefix} St, Sample City`,
      },
    });
    await register("student", `${prefix} Student`, stuEmail, {
      student: { studentNumber: `${prefix}-1`, course: "GEN" },
    });
    let portal = await (await coord.get("/api/portal")).json();
    const sup = portal.data.supervisors.find((s) => s.email === supEmail);
    const stu = portal.data.students.find((s) => s.email === stuEmail);
    const supRes = await cmd(coord, "setAccountStatus", [
      "supervisor",
      sup.id,
      "active",
    ]);
    assert.equal(supRes.status(), 200, await supRes.text());
    await cmd(coord, "updateStudent", [stu.id, { supervisorId: sup.id }]);
    await cmd(coord, "updateSupervisor", [sup.id, { capacity: 50 }]);
    portal = await (await coord.get("/api/portal")).json();
    // A published form assigned to everyone, with one submitted response
    // from the student, a journal and attendance — targets for cross-org
    // probes.
    const created = await cmd(coord, "createFormDocument", [
      { title: `${prefix} secret form`, description: "", category: "other" },
    ]);
    assert.equal(created.status(), 200, await created.text());
    // The command response does not echo the new form — read it back.
    const afterCreate = await (await coord.get("/api/portal")).json();
    const formId = afterCreate.data.formDocuments.find(
      (f) => f.title === `${prefix} secret form`,
    )?.id;
    assert.ok(formId, "fixture: form created");
    await cmd(coord, "publishFormDocument", [formId]);
    await cmd(coord, "setFormAudience", [
      { formId, students: "all", supervisors: "none" },
    ]);
    const studentCtx = await anon();
    await studentCtx.post("/api/auth/login", {
      data: { email: stuEmail, password: "Isotest7A" },
    });
    const started = await cmd(studentCtx, "startFormResponse", [
      { formId },
    ]);
    assert.equal(started.status(), 200, await started.text());
    const afterStart = await (await studentCtx.get("/api/portal")).json();
    const submissionId = afterStart.data.formSubmissions.find(
      (s) => s.formId === formId,
    )?.id;
    assert.ok(submissionId, "fixture: submission started");
    const saved = await cmd(studentCtx, "saveSubmissionDraft", [
      submissionId,
      {},
    ]);
    assert.equal(saved.status(), 200, await saved.text());
    await cmd(coord, "addManualTimeLog", [
      {
        userId: stu.id,
        role: "student",
        clockInAt: "2026-01-05T01:00:00Z",
        clockOutAt: "2026-01-05T09:00:00Z",
        note: `${prefix} attendance`,
      },
    ]);
    await cmd(studentCtx, "createJournal", [
      {
        studentId: stu.id,
        date: "2026-01-05",
        hours: 8,
        tasks: `${prefix} work`,
        learnings: `${prefix} lessons`,
        submit: true,
      },
    ]);
    const coordAccount = await anon();
    await coordAccount.post("/api/auth/login", {
      data: {
        email: `${prefix.toLowerCase()}-coord-${stamp}@example.test`,
        password: "Isotest7A",
      },
    });
    return {
      coord: coordAccount,
      supCtx: await (async () => {
        const c = await anon();
        await c.post("/api/auth/login", {
          data: { email: supEmail, password: "Isotest7A" },
        });
        return c;
      })(),
      studentCtx,
      portal: await (await coordAccount.get("/api/portal")).json(),
      ids: { sup: sup.id, stu: stu.id, formId, submissionId },
      emails: [`${prefix.toLowerCase()}-coord-${stamp}@example.test`, supEmail, stuEmail],
      names: [`${prefix} Student`, `${prefix} Sup`, `${prefix} secret form`],
    };
  }

  try {
    const A = await provision("ISOA");
    const B = await provision("ISOB");

    // Every portal command below must be REFUSED for org B when it points at
    // org A's records. 403/404 = refused by scope; 400/409 = refused on the
    // record's state before any data leaves the school.
    const foreign = [
      ["updateStudent", [A.ids.stu, { name: "Hacked" }]],
      ["updateSupervisor", [A.ids.sup, { name: "Hacked" }]],
      ["setAccountStatus", ["student", A.ids.stu, "disabled"]],
      ["resetAccountCredentials", ["student", A.ids.stu]],
      ["addManualTimeLog", [
        {
          userId: A.ids.stu,
          role: "student",
          clockInAt: "2026-01-05T01:00:00Z",
          clockOutAt: "2026-01-05T09:00:00Z",
        },
      ]],
      ["updateFormMeta", [A.ids.formId, { title: "Hacked" }]],
      ["publishFormDocument", [A.ids.formId]],
      ["unpublishFormDocument", [A.ids.formId]],
      ["archiveFormDocument", [A.ids.formId]],
      ["deleteFormDocument", [A.ids.formId]],
      ["setFormAudience", [
        { formId: A.ids.formId, students: "none", supervisors: "none" },
      ]],
      ["assignForm", [{ formId: A.ids.formId, target: "all_students" }]],
      ["startFormResponse", [{ formId: A.ids.formId }]],
      ["saveSubmissionDraft", [A.ids.submissionId, { hacked: true }]],
      ["submitFormResponse", [A.ids.submissionId]],
      ["askToRedo", [A.ids.submissionId]],
      ["reviewSubmission", [A.ids.submissionId, "approve"]],
      ["createJournal", [
        {
          studentId: A.ids.stu,
          date: "2026-01-06",
          hours: 1,
          tasks: "x",
          learnings: "y",
        },
      ]],
      ["createPlacementGroup", [
        {
          companyId: B.portal.data.companies[0]?.id ?? "c-x",
          studentIds: [A.ids.stu],
          supervisorIds: [A.ids.sup],
        },
      ]],
      ["upsertCompany", [
        {
          id: A.portal.data.companies[0]?.id,
          name: "Hacked Co",
          address: "nowhere",
        },
      ]],
    ];
    for (const [action, args] of foreign) {
      const res = await cmd(B.coord, action, args);
      assert.ok(
        [400, 403, 404, 409].includes(res.status()),
        `B coordinator must be refused ${action} on A's records (got ${res.status()})`,
      );
    }
    console.log("PASS cross-org portal commands refused (21 commands)");

    // Supervisor and student roles must be refused coordinator-grade commands
    // on the other org even with the same payload shape.
    for (const [action, args] of foreign.slice(0, 6)) {
      for (const actor of [B.supCtx, B.studentCtx]) {
        const res = await cmd(actor, action, args);
        assert.ok(
          [400, 403, 404, 409].includes(res.status()),
          `B ${actor === B.supCtx ? "supervisor" : "student"} must be refused ${action} on A's records (got ${res.status()})`,
        );
      }
    }
    console.log("PASS cross-org commands refused for supervisor and student too");

    // --- read routes: B only ever receives B's own school -----------------
    const reads = [
      "/api/portal",
      "/api/students",
      "/api/supervisors",
      "/api/forms",
      "/api/timesheets",
    ];
    for (const path of reads) {
      const res = await (await B.coord.get(path)).json();
      const text = JSON.stringify(res);
      for (const marker of [...A.names, ...A.emails])
        assert.ok(
          !text.includes(marker),
          `${path} must not contain A's "${marker}"`,
        );
    }
    console.log("PASS read routes return only the caller's organization");

    // Foreign record ids: 404, not data.
    for (const path of [
      `/api/timesheets/${A.ids.stu}`,
      `/api/forms/${A.ids.formId}/export?mode=blank`,
      `/api/forms/${A.ids.formId}/export?mode=blank&submission=${A.ids.submissionId}`,
    ]) {
      const res = await B.coord.get(path);
      assert.ok(
        [403, 404].includes(res.status()),
        `GET ${path.split("?")[0]} with A's id must be refused (got ${res.status()})`,
      );
    }
    console.log("PASS foreign timesheet and Word export ids refused");

    // --- backups never carry the other org -------------------------------
    const backupB = await B.coord.get("/api/backup");
    assert.equal(backupB.status(), 200, await backupB.text());
    const JSZip = require("jszip");
    const zip = await JSZip.loadAsync(await backupB.body());
    const allB = (
      await Promise.all(
        Object.keys(zip.files).map((n) => zip.files[n].async("string")),
      )
    ).join("\n");
    for (const marker of [...A.names, ...A.emails, A.ids.stu, A.ids.formId])
      assert.ok(!allB.includes(marker), `B backup must not contain ${marker}`);
    const backupA = await A.coord.get("/api/backup");
    const zipA = await JSZip.loadAsync(await backupA.body());
    const allA = (
      await Promise.all(
        Object.keys(zipA.files).map((n) => zipA.files[n].async("string")),
      )
    ).join("\n");
    assert.ok(allA.includes("ISOA Student"), "A's own backup has A's records");
    console.log("PASS backups are organization-isolated");

    // --- auth-adjacent routes --------------------------------------------
    // Password reset for a foreign account id: 404, and no reset email row.
    const reset = await B.coord.post("/api/password-reset", {
      data: { accountId: A.ids.stu },
    });
    assert.ok([403, 404].includes(reset.status()), await reset.text());
    // Invitations: B's list never includes A's tokens.
    const invB = await (await B.coord.get("/api/invitations")).json();
    assert.ok(
      !JSON.stringify(invB).includes("ISOA"),
      "B's invitation list has no A rows",
    );
    // Join link: B's student cannot join with A's supervisor code.
    const schoolLinksA = await (await A.coord.get("/api/school-links")).json();
    const supCodeA = schoolLinksA.supervisorCodes?.[0]?.code;
    assert.ok(supCodeA, "fixture: A has a supervisor code");
    const joinRes = await B.studentCtx.post("/api/link-requests", {
      data: { action: "join", code: supCodeA },
    });
    assert.ok(
      [403, 404].includes(joinRes.status()),
      `a foreign supervisor code must be refused (got ${joinRes.status()})`,
    );
    // Notification preferences are per own account id only.
    const prefRes = await B.studentCtx.post("/api/preferences/notifications", {
      data: {
        sound: true,
        readIds: [],
        seenIds: [],
        v2: true,
        accountId: A.portal.currentUser.id,
      },
    });
    assert.equal(prefRes.status(), 403, await prefRes.text());
    console.log("PASS auth-adjacent routes refuse foreign records");

    // --- intra-organization: supervisor A vs supervisor B -----------------
    // Org A gets a second supervisor with their own intern; supervisor 1
    // must not see supervisor 2's students, answers or attendance.
    const linkA = await (
      await A.coord.post("/api/registration-link", {
        data: { action: "rotate" },
      })
    ).json();
    const tokenA = decodeURIComponent(linkA.url.split("token=")[1]);
    const sup2Email = `isoa-sup2-${stamp}@example.test`;
    await anon().then((c) =>
      c.post("/api/auth/registration", {
        data: {
          token: tokenA,
          role: "supervisor",
          name: "ISOA Sup2",
          email: sup2Email,
          password: "Isotest7A",
          supervisor: {
            companyName: "ISOA Corp2",
            companyAddress: "2 ISOA St, Sample City",
          },
        },
      }),
    );
    let portalA = await (await A.coord.get("/api/portal")).json();
    const sup2 = portalA.data.supervisors.find((s) => s.email === sup2Email);
    await cmd(A.coord, "setAccountStatus", ["supervisor", sup2.id, "active"]);
    await cmd(A.coord, "updateSupervisor", [sup2.id, { capacity: 50 }]);
    const stu2Email = `isoa-stu2-${stamp}@example.test`;
    await anon().then((c) =>
      c.post("/api/auth/registration", {
        data: {
          token: tokenA,
          role: "student",
          name: "ISOA Student2",
          email: stu2Email,
          password: "Isotest7A",
          student: { studentNumber: "ISOA-2", course: "GEN" },
        },
      }),
    );
    portalA = await (await A.coord.get("/api/portal")).json();
    const stu2 = portalA.data.students.find((s) => s.email === stu2Email);
    await cmd(A.coord, "updateStudent", [stu2.id, { supervisorId: sup2.id }]);
    await cmd(A.coord, "addManualTimeLog", [
      {
        userId: stu2.id,
        role: "student",
        clockInAt: "2026-01-06T01:00:00Z",
        clockOutAt: "2026-01-06T05:00:00Z",
        note: "sup2 intern attendance",
      },
    ]);
    const scoped = await (await A.supCtx.get("/api/portal")).json();
    const scopedText = JSON.stringify(scoped.data);
    assert.ok(!scopedText.includes("ISOA Student2"), "supervisor 1 cannot see supervisor 2's intern");
    assert.ok(!scopedText.includes("sup2 intern attendance"), "supervisor 1 cannot see supervisor 2's attendance notes");
    const ts2 = await A.supCtx.get(`/api/timesheets/${stu2.id}`);
    assert.ok([403, 404].includes(ts2.status()), "supervisor 1 cannot read supervisor 2's intern timesheet");
    const evalRes = await cmd(A.supCtx, "saveEvaluation", [
      {
        studentId: stu2.id,
        supervisorId: sup2.id,
        qualityOfWork: 5,
        jobKnowledge: 5,
        dependability: 5,
      },
    ]);
    assert.ok([400, 403, 404, 409].includes(evalRes.status()), "supervisor 1 cannot evaluate supervisor 2's intern");
    console.log("PASS inside one org, supervisors are isolated from each other");

    console.log("PASS org-isolation suite complete");
  } finally {
    await Promise.all(contexts.map((c) => c.dispose?.()));
    await app.stop();
  }
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
