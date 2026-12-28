/* Part D — Word export matches the form: every block type appears in order
 * with the same structure in the .docx; print settings (font/paper/margins)
 * apply; nothing is silently skipped.
 * Run: node tests/word-export-blocks.cjs
 */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { execSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { startServer } = require("./server-harness.cjs");

const uuid = () => globalThis.crypto.randomUUID();

async function asRole(page, role) {
  await page.evaluate(async (role) => {
    const session = await (await fetch("/api/auth/session")).json();
    const actor = session.demoAccounts.find((u) => u.role === role);
    const response = await fetch("/api/auth/demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: actor.id }),
    });
    if (!response.ok) throw new Error(await response.text());
  }, role);
}

async function cmd(page, action, args = [], ids = []) {
  return page.evaluate(
    async ({ action, args, ids }) => {
      const response = await fetch("/api/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          args,
          ids,
          requestId: globalThis.crypto.randomUUID(),
        }),
      });
      const body = await response.json().catch(() => ({}));
      return { status: response.status, body };
    },
    { action, args, ids },
  );
}

(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  const app = await startServer(3145);
  try {
    await page.goto(app.baseURL);
    await page.waitForTimeout(400);
    await asRole(page, "coordinator");

    const created = await cmd(page, "createFormDocument", [
      { title: "Block coverage export", description: "", category: "other" },
    ], [uuid()]);
    assert.equal(created.status, 200, "create form");
    const formId = (await page.evaluate(async () => (await (await fetch("/api/portal")).json()).data))
      .formDocuments.find((f) => f.title === "Block coverage export").id;

    // Every block type through the form-code path (setFormBlocks).
    const blocks = [
      { id: "hdr", type: "header", text: "COVERAGE HEADER 90210" },
      { id: "title", type: "heading", level: 1, text: "Coverage heading one" },
      { id: "sub", type: "heading", level: 2, text: "Coverage heading two", alignment: "center" },
      { id: "para", type: "paragraph", text: "Coverage paragraph body." },
      { id: "instr", type: "instruction", text: "Coverage instruction." },
      { id: "div", type: "divider" },
      { id: "short", type: "short-answer", label: "Coverage short", required: true },
      { id: "long", type: "long-answer", label: "Coverage long" },
      { id: "num", type: "number", label: "Coverage number" },
      { id: "date", type: "date", label: "Coverage date" },
      { id: "time", type: "time", label: "Coverage time" },
      { id: "mc", type: "multiple-choice", label: "Coverage choice", options: ["Alpha", "Beta"] },
      { id: "cbx", type: "checkboxes", label: "Coverage boxes", options: ["Gamma", "Delta"] },
      { id: "dd", type: "dropdown", label: "Coverage dropdown", options: ["Epsilon"] },
      { id: "scale", type: "linear-scale", label: "Coverage scale", min: 1, max: 5, step: 1 },
      { id: "tbl", type: "table", label: "Coverage table", rows: ["RowA"], columns: ["ColX", "ColY"] },
      { id: "bul", type: "bulleted-list", text: "Coverage bullets", items: ["bullet item one", "bullet item two"] },
      { id: "numl", type: "numbered-list", text: "Coverage steps", items: ["step one", "step two"] },
      { id: "img", type: "image", caption: "Coverage image caption" },
      { id: "brk", type: "page-break" },
      { id: "sig", type: "signature", caption: "Coverage signature" },
      { id: "ftr", type: "footer", text: "COVERAGE FOOTER 112233" },
    ];
    const set = await cmd(page, "setFormBlocks", [formId, blocks]);
    assert.equal(set.status, 200, `setFormBlocks (${set.status}: ${JSON.stringify(set.body).slice(0, 160)})`);
    const pub = await cmd(page, "publishFormDocument", [formId]);
    assert.equal(pub.status, 200, `publish (${pub.status})`);

    // Print settings through updateFormMeta.
    const printSet = await cmd(page, "updateFormMeta", [
      formId,
      { print: { font: "sans", size: 12, paper: "a4", margins: "narrow" } },
    ]);
    assert.equal(printSet.status, 200, `print settings (${printSet.status}: ${JSON.stringify(printSet.body).slice(0, 160)})`);

    const buf = await page.evaluate(async (formId) => {
      const r = await fetch(`/api/forms/${formId}/export?mode=sample`);
      if (!r.ok) throw new Error(`export failed ${r.status}: ${await r.text()}`);
      return Array.from(new Uint8Array(await r.arrayBuffer()));
    }, formId);

    const tmp = path.join("/tmp", `coverage-${Date.now()}.docx`);
    fs.writeFileSync(tmp, Buffer.from(buf));
    const outdir = path.join("/tmp", `docx-${Date.now()}`);
    fs.mkdirSync(outdir, { recursive: true });
    execSync(`python3 -c "
import zipfile, sys
zipfile.ZipFile('${tmp}').extractall('${outdir}')
"`);
    const documentXml = fs.readFileSync(path.join(outdir, "word/document.xml"), "utf8");
    let stylesXml = "";
    try { stylesXml = fs.readFileSync(path.join(outdir, "word/styles.xml"), "utf8"); } catch {}
    let headerXml = "";
    let footerXml = "";
    for (const f of fs.readdirSync(path.join(outdir, "word"))) {
      if (f.startsWith("header")) headerXml += fs.readFileSync(path.join(outdir, "word", f), "utf8");
      if (f.startsWith("footer")) footerXml += fs.readFileSync(path.join(outdir, "word", f), "utf8");
    }

    const mustContain = [
      ["heading 1", /Coverage heading one/],
      ["heading 2", /Coverage heading two/],
      ["paragraph", /Coverage paragraph body\./],
      ["instruction", /Coverage instruction\./],
      ["short answer", /Coverage short:/],
      ["long answer", /Coverage long:/],
      ["number", /Coverage number:/],
      ["date", /Coverage date:/],
      ["time", /Coverage time:/],
      ["multiple choice", /Coverage choice:/],
      ["checkboxes", /Coverage boxes:/],
      ["dropdown", /Coverage dropdown:/],
      ["linear scale", /Coverage scale:/],
      ["table header col", /ColX/],
      ["table row", /RowA/],
      ["bulleted list item", /bullet item one/],
      ["numbered list item", /step one/],
      ["image placeholder (never skipped)", /\[Image placeholder\]/],
      ["image caption", /Coverage image caption/],
      ["signature line", /Coverage signature: ____/],
      ["page break", /w:type="page"/],
    ];
    const missing = [];
    for (const [label, re] of mustContain) {
      if (!re.test(documentXml)) missing.push(label);
    }
    assert.deepEqual(missing, [], `missing in document.xml: ${missing.join(", ")}`);
    assert.match(headerXml, /COVERAGE HEADER 90210/, "header block on every page");
    assert.match(footerXml, /COVERAGE FOOTER 112233/, "footer block on every page");
    // Print settings: sans font + A4 paper + narrow margins.
    assert.match(stylesXml, /Arial/, "sans font applied");
    assert.match(documentXml, /w:w="11906"/, "A4 page width applied");
    assert.match(documentXml, /w:left="720"/, "narrow margin applied");
    assert.equal(documentXml.split("Coverage heading one").length, 2, "title not duplicated");

    // Divider + order: divider renders as a border rule and comes after instruction.
    const divIdx = documentXml.indexOf("Coverage instruction");
    const borderIdx = documentXml.indexOf('w:val="single"');
    assert.ok(borderIdx > divIdx, "divider border follows the instruction block");

    fs.rmSync(tmp, { force: true });
    fs.rmSync(outdir, { recursive: true, force: true });
    console.log("WORD-EXPORT PART D PASSED");
  } catch (error) {
    console.error("WORD-EXPORT PART D FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await app.stop();
  }
})();
