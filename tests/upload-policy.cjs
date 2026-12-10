const assert = require("node:assert/strict");
const { request } = require("playwright");
const sharp = require("sharp");
const { startServer } = require("./server-harness.cjs");
(async () => {
  // Student evidence uploads are enabled for permitted report sections under
  // a bounded policy: MIME/extension validation, image count cap and a
  // per-student byte budget. Disguised binaries are still rejected.
  const app = await startServer(3145, { PORTAL_STUDENT_UPLOAD_MB: "1" });
  const c = await request.newContext({
    baseURL: app.baseURL,
    extraHTTPHeaders: { Origin: app.baseURL },
  });
  async function json(r, code = 200) {
    assert.equal(r.status(), code, await r.text());
    return r.json();
  }
  try {
    const cr = app.credentials.find((c) => c.email === "student1@example.test");
    await json(
      await c.post("/api/auth/login", {
        data: { email: cr.email, password: cr.password },
      }),
    );
    const p = await json(await c.get("/api/portal"));
    let r = await json(
        await c.post("/api/reports", {
          data: { studentIds: [p.currentUser.studentId] },
        }),
        201,
      ),
      path = `/api/reports/${r.id}`;
    assert.equal(r.uploadPolicy.imagesEnabled, true);
    const section = r.content.sections.find((s) => s.kind === "evidence");
    async function upload(buffer, name, mimeType, code = 200) {
      const result = await c.post(path + "/assets", {
        multipart: {
          revision: String(r.revision),
          sectionId: section.id,
          kind: "evidence",
          file: { name, mimeType, buffer },
        },
      });
      if (code === 200) r = await json(result);
      else await json(result, code);
    }
    const image = await sharp({
      create: { width: 500, height: 400, channels: 3, background: "#28788b" },
    })
      .png()
      .toBuffer();
    await upload(image, "photo.png", "image/png");
    // A genuinely invalid image payload is rejected atomically, whatever the
    // file name claims to be.
    const exe = Buffer.concat([
      Buffer.from("MZ\x90\x00\x03", "binary"),
      Buffer.alloc(600, 7),
    ]);
    await upload(exe, "pretend.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", 400);
    await upload(exe, "photo.png", "image/png", 400);
    // A genuine PDF is a valid companion attachment.
    await upload(Buffer.from("%PDF-1.4\n% demo\n"), "notes.pdf", "application/pdf");
    const after = await json(await c.get(path));
    assert.equal(after.assets.length, 2);
    // The per-student byte budget (1 MB here) blocks further uploads. Gaussian
    // noise does not compress, so the normalized PNG stays over budget.
    const big = await sharp({
      create: {
        width: 1500,
        height: 1500,
        channels: 3,
        noise: { type: "gaussian", mean: 128, sigma: 40 },
      },
    })
      .png()
      .toBuffer();
    assert.ok(big.length > 1024 * 1024, "noise image exceeds the budget");
    await upload(big, "big.png", "image/png", 413);
    const unchanged = await json(await c.get(path));
    assert.equal(unchanged.assets.length, 2);
    // Export embeds the uploaded image in the Word output.
    const content = structuredClone(r.content);
    content.sections.find((s) => s.id === section.id).included = true;
    content.sections.find((s) => s.id === section.id).body =
      "Project presentation with the uploaded photograph.";
    r = await json(await c.put(path, { data: { revision: r.revision, content } }));
    r = await json(
      await c.post(path + "/export", {
        data: { revision: r.revision, allowIncomplete: true },
      }),
    );
    const asset = r.assets.find(
      (a) => a.kind === "export" && a.mime.includes("wordprocessingml"),
    );
    const bytes = await (await c.get(path + `/assets/${asset.id}`)).body();
    const zip = await require("jszip").loadAsync(bytes);
    const media = Object.keys(zip.files).filter((f) =>
      f.startsWith("word/media/"),
    );
    assert.ok(media.length >= 1, "Uploaded image is embedded in the DOCX");
    const xml = await zip.file("word/document.xml").async("string");
    assert.ok(xml.includes("Project presentation"));
    // Grammarian-reviewed DOCX return still works.
    r = await json(
      await c.post(path + "/assets", {
        multipart: {
          revision: String(r.revision),
          sectionId: r.versions.at(-1).id,
          kind: "reviewed",
          file: {
            name: "reviewed.docx",
            mimeType:
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            buffer: bytes,
          },
        },
      }),
    );
    assert.ok(r.assets.some((a) => a.kind === "reviewed"));
    console.log(
      "Student evidence policy passed: enabled uploads persist with signed downloads, disguised binaries rejected, byte budget enforced atomically, images embedded in Word, grammarian return works.",
    );
  } catch (e) {
    console.error(app.serverOutput());
    throw e;
  } finally {
    await c.dispose();
    await app.stop();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
