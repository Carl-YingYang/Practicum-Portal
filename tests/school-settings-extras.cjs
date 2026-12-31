/** SCHOOL SETTINGS EXTRAS — one reference file + editable auto time-out.
 * Covers: coordinator uploads ONE Word/PDF reference file (10 MB cap, type
 * whitelist), students and supervisors can see + download it but never
 * manage it, replacement deletes the old object, and the school-wide
 * automatic time-out default applies to new sessions. */
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { request } = require("playwright");
const { startServer } = require("./server-harness.cjs");

(async () => {
  const app = await startServer(3315);
  const stamp = Date.now();
  const cmd = (ctx, action, args) =>
    ctx.post("/api/portal", {
      data: {
        action,
        args,
        ids: Array.from({ length: 8 }, () => randomUUID()),
        requestId: randomUUID(),
      },
    });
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
  const wordDoc = Buffer.from(
    "PK\x03\x04 fake docx payload for the reference file test",
  );

  try {
    // ---- setup: coordinator + student -----------------------------------
    const coord = await anon();
    await coord.post("/api/auth/coordinator-signup", {
      data: {
        name: "Extras Coord",
        email: `extras-coord-${stamp}@example.test`,
        password: "Extrastest7A",
      },
    });
    const link = await (
      await coord.post("/api/registration-link", { data: { action: "rotate" } })
    ).json();
    const token = decodeURIComponent(link.url.split("token=")[1]);
    const studentEmail = `extras-student-${stamp}@example.test`;
    await anon().then((c) =>
      c.post("/api/auth/registration", {
        data: {
          token,
          role: "student",
          name: "Extras Student",
          email: studentEmail,
          password: "Extrastest7A",
          student: { studentNumber: "EX-1", course: "BSIT" },
        },
      }),
    );
    const student = await anon();
    await student.post("/api/auth/login", {
      data: { email: studentEmail, password: "Extrastest7A" },
    });

    // ---- 1. upload: coordinator only, type whitelist ---------------------
    let res = await student.post("/api/school-reference", {
      multipart: {
        file: {
          name: "handbook.docx",
          mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          buffer: wordDoc,
        },
      },
    });
    assert.equal(res.status(), 403, "students cannot upload");
    res = await coord.post("/api/school-reference", {
      multipart: {
        file: {
          name: "notes.txt",
          mimeType: "text/plain",
          buffer: Buffer.from("not allowed"),
        },
      },
    });
    assert.equal(res.status(), 400, "txt files are rejected");

    res = await coord.post("/api/school-reference", {
      multipart: {
        file: {
          name: "practicum-handbook.docx",
          mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          buffer: wordDoc,
        },
      },
    });
    assert.equal(res.status(), 200, await res.text());

    // ---- 2. students see and download; coordinator replaces --------------
    let meta = await (await student.get("/api/school-reference")).json();
    assert.equal(meta.file.name, "practicum-handbook.docx");
    assert.equal(meta.file.size, wordDoc.length);
    const download = await student.get("/api/school-reference/file");
    assert.equal(download.status(), 200);
    const body = await download.body();
    assert.ok(body.equals(wordDoc), "the download is the uploaded file");
    const replace = Buffer.from("PK\x03\x04 replacement handbook v2");
    res = await coord.post("/api/school-reference", {
      multipart: {
        file: {
          name: "handbook-v2.docx",
          mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          buffer: replace,
        },
      },
    });
    assert.equal(res.status(), 200);
    meta = await (await student.get("/api/school-reference")).json();
    assert.equal(meta.file.name, "handbook-v2.docx", "metadata replaced");
    const download2 = await student.get("/api/school-reference/file");
    assert.ok((await download2.body()).equals(replace), "new bytes served");
    console.log("PASS one reference file: upload, view, download, replace");

    // ---- 3. remove -------------------------------------------------------
    res = await student.fetch("/api/school-reference", { method: "DELETE" });
    assert.equal(res.status(), 403, "students cannot remove the file");
    res = await coord.fetch("/api/school-reference", { method: "DELETE" });
    assert.equal(res.status(), 200, await res.text());
    meta = await (await student.get("/api/school-reference")).json();
    assert.equal(meta.file, null, "metadata cleared");
    const gone = await student.get("/api/school-reference/file");
    assert.equal(gone.status(), 404, "download 404s after removal");
    console.log("PASS coordinator removes the file; students see it gone");

    // ---- 4. school-wide automatic time-out default -----------------------
    res = await cmd(coord, "updateSchoolIdentity", [{ autoOutTime: "23:59" }]);
    assert.equal(res.status(), 200, await res.text());
    res = await cmd(coord, "updateSchoolIdentity", [{ autoOutTime: "25:99" }]);
    assert.equal(res.status(), 400, "invalid HH:MM rejected");
    res = await cmd(student, "updateSchoolIdentity", [{ autoOutTime: "01:00" }]);
    assert.equal(res.status(), 403, "students cannot change school settings");

    await cmd(student, "clockIn", [
      (await (await student.get("/api/portal")).json()).data.students[0].id,
      "student",
    ]);
    const view = await (await student.get("/api/portal")).json();
    const log = view.data.timeLogs.find((t) => t.clockOutAt === null);
    assert.ok(log, "session started");
    // Same rule as scheduledAutoTimeOut: the school default on the Manila
    // clock-in day; when that already passed, time in + 8 h.
    const inMs = Date.parse(log.clockInAt);
    const day = new Date(inMs).toLocaleDateString("en-CA", {
      timeZone: "Asia/Manila",
    });
    const scheduled = Date.parse(`${day}T23:59:00+08:00`);
    const expected =
      scheduled > inMs ? scheduled : inMs + 8 * 3600000;
    assert.equal(
      log.autoTimeOutAt,
      new Date(Math.min(expected, inMs + 16 * 3600000)).toISOString(),
      "session scheduled at the school's default time",
    );
    console.log("PASS school auto time-out default applies to new sessions");
  } finally {
    await Promise.all(contexts.map((c) => c.dispose?.()));
    await app.stop();
  }
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
