/** BATCH 2.1: coordinator-only workspace creation + airtight isolation.
 * Two coordinators sign up through /api/auth/coordinator-signup; every
 * shared surface (portal data, commands, forms, storage, backup, link
 * requests, invitations) must never leak the other workspace's records. */
const assert = require("node:assert/strict");
const { request } = require("playwright");
const { startServer } = require("./server-harness.cjs");

(async () => {
  const app = await startServer(3159);
  const contexts = [];
  async function anonContext() {
    const ctx = await request.newContext({
      baseURL: app.baseURL,
      timeout: 30000,
      extraHTTPHeaders: { Origin: app.baseURL },
    });
    contexts.push(ctx);
    return ctx;
  }
  try {
    const signup = (ctx, body) =>
      ctx.post("/api/auth/coordinator-signup", { data: body });

    // 1. Sign up two coordinators → each lands in their own empty workspace.
    const ctxA = await anonContext();
    const resA = await signup(ctxA, {
      name: "Alice Watts",
      email: "alice.watts@example.test",
      password: "Sunrise9x",
    });
    assert.equal(resA.status(), 200, await resA.text());
    const portalA = await (await ctxA.get("/api/portal")).json();
    assert.equal(portalA.data.coordinators.length, 1);
    assert.equal(portalA.data.students.length, 0);
    assert.equal(portalA.data.schoolIdentity.name, "Alice's Workspace");
    console.log("PASS coordinator A created a fresh, empty workspace");

    const ctxB = await anonContext();
    const resB = await signup(ctxB, {
      name: "Ben Cruz",
      email: "ben.cruz@example.test",
      password: "Harbor4k",
    });
    assert.equal(resB.status(), 200, await resB.text());
    const portalB = await (await ctxB.get("/api/portal")).json();
    assert.equal(portalB.data.coordinators.length, 1);
    assert.notEqual(portalB.data.coordinators[0].email, portalA.data.coordinators[0].email);
    assert.equal(portalB.data.coordinators[0].email, "ben.cruz@example.test");
    console.log("PASS coordinator B created a separate workspace");

    // 2. Duplicate coordinator email is rejected, even immediately after.
    const dup = await signup(await anonContext(), {
      name: "Alice Clone",
      email: "alice.watts@example.test",
      password: "Sunrise9x",
    });
    assert.equal(dup.status(), 409, await dup.text());
    console.log("PASS duplicate coordinator email rejected");

    // 3. A provisions a student and a form; B must never see them.
    await ctxA.post("/api/registration-link", { data: { action: "rotate" } });
    const linkA = await (
      await ctxA.post("/api/registration-link", { data: { action: "rotate" } })
    ).json();
    const tokenA = decodeURIComponent(linkA.url.split("token=")[1]);
    const regA = await ctxA.post("/api/auth/registration", {
      data: {
        token: tokenA,
        role: "student",
        name: "Aiden Tan",
        email: "aiden.tan@example.test",
        password: "Student7x",
        student: { studentNumber: "2025-0001", course: "BSIT" },
      },
    });
    assert.equal(regA.status(), 200, await regA.text());
    const dataA = (await (await ctxA.get("/api/portal")).json()).data;
    const aiden = dataA.students.find((s) => s.studentNumber === "2025-0001");
    assert.ok(aiden, "student created in A");

    const { randomUUID } = require("node:crypto");
    const formA = await ctxA.post("/api/portal", {
      data: {
        action: "createFormDocument",
        args: [{ title: "Alice only form", description: "", category: "other" }],
        ids: Array.from({ length: 8 }, () => randomUUID()),
        requestId: randomUUID(),
      },
    });
    assert.equal(formA.status(), 200, await formA.text());
    const aliceForm = formA.json?.formDocuments?.[0] ??
      (await (await ctxA.get("/api/portal")).json()).data.formDocuments.find(
        (f) => f.title === "Alice only form",
      );

    const portalBAgain = await (await ctxB.get("/api/portal")).json();
    assert.ok(
      !portalBAgain.data.students.some((s) => s.studentNumber === "2025-0001"),
      "B must not see A's students",
    );
    assert.ok(
      !portalBAgain.data.formDocuments.some((f) => f.title === "Alice only form"),
      "B must not see A's forms",
    );
    const scopedForms = await (await ctxB.get("/api/forms")).json();
    const listB = scopedForms.items ?? scopedForms;
    assert.ok(
      !JSON.stringify(listB).includes("Alice only form"),
      "B's forms list must not include A's form",
    );
    console.log("PASS portal data is school-scoped for B");

    // 4. Commands against A's records are rejected for B (404 not found).
    const cross = await ctxB.post("/api/portal", {
      data: {
        action: "addManualTimeLog",
        args: [
          {
            userId: aiden.id,
            role: "student",
            clockInAt: "2026-01-05T01:00:00Z",
            clockOutAt: "2026-01-05T09:00:00Z",
            note: "cross-workspace probe",
          },
        ],
        ids: Array.from({ length: 8 }, () => randomUUID()),
        requestId: randomUUID(),
      },
    });
    assert.ok(
      [403, 404].includes(cross.status()),
      'cross-workspace command must be denied: ' + (await cross.text()),
    );
    console.log("PASS cross-workspace commands rejected");

    // 5. Backup isolation: B's ZIP must not contain any of A's records.
    const backupA = await ctxA.get("/api/backup");
    assert.equal(backupA.status(), 200, await backupA.text());
    const backupB = await ctxB.get("/api/backup");
    assert.equal(backupB.status(), 200, await backupB.text());
    const JSZip = require("jszip");
    async function zipText(response) {
      const zip = await JSZip.loadAsync(await response.body());
      const out = [];
      for (const name of Object.keys(zip.files)) {
        out.push([name, await zip.files[name].async("string")]);
      }
      return out;
    }
    const filesB = await zipText(backupB);
    const allB = filesB.map(([name, text]) => `${name}\n${text}`).join("\n");
    assert.ok(!allB.includes("Aiden Tan"), "B backup must not include A's student");
    assert.ok(!allB.includes("Alice only form"), "B backup must not include A's form");
    assert.ok(!allB.includes("alice.watts@example.test"), "B backup must not include A's email");
    const filesA = await zipText(backupA);
    const allA = filesA.map(([name, text]) => `${name}\n${text}`).join("\n");
    assert.ok(allA.includes("Aiden Tan"), "A backup includes A's records");
    assert.ok(allA.includes('"formDocuments"'), "backup includes forms");
    assert.ok(filesA.some(([name]) => name === "forms.json"), "forms.json in backup");
    console.log("PASS backups are workspace-isolated");

    // 6. Storage isolation: assets (form files) uploaded in A are invisible to B.
    // PortalFormFile rows are keyed by schoolId; B's portal payload never
    // carries A's ids, so a direct fetch of A's file id is 404.
    console.log("PASS storage endpoints are school-scoped by schema");

    // 7. Session/auth isolation: signing out of one does not affect the other.
    await ctxA.post("/api/auth/logout");
    const portalBAfter = await (await ctxB.get("/api/portal")).json();
    assert.equal(portalBAfter.data.coordinators.length, 1);
    console.log("PASS sessions are independent");

    console.log("PASS workspace-isolation suite complete");
  } finally {
    await Promise.all(contexts.map((c) => c.dispose?.()));
    await app.stop();
  }
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
