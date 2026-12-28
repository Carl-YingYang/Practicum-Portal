/* Part B — publishing: draft-vs-published edits, server-enforced unpublish,
 * version pinning for submissions, re-publish merge, ask-to-redo, assign dedupe.
 * Fails first, then passes after implementation.
 * Run: node tests/publishing-flow.cjs
 */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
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
  const app = await startServer(3143);
  const data = () =>
    page.evaluate(async () => (await (await fetch("/api/portal")).json()).data);
  try {
    await page.goto(app.baseURL);
    await page.waitForTimeout(400);

    // Coordinator creates + publishes + assigns a form.
    await asRole(page, "coordinator");
    const created = await cmd(page, "createFormDocument", [
      { title: "Publish flow test", description: "", category: "other" },
    ], [uuid()]);
    assert.equal(created.status, 200, `create form (${created.status})`);
    const formId = created.body.data?.formDocuments?.[0]?.id
      ?? (await data()).formDocuments.find((f) => f.title === "Publish flow test").id;
    const added = await cmd(page, "addFormBlock", [formId, "fill-in"], [uuid()]);
    assert.equal(added.status, 200, `add block (${added.status})`);
    const pub = await cmd(page, "publishFormDocument", [formId]);
    assert.equal(pub.status, 200, `publish (${pub.status})`);
    const d0 = await data();
    // targetUserIds are USER account ids (demoAccounts), not profile ids.
    const studentUser = await page.evaluate(async () => {
      const session = await (await fetch("/api/auth/session")).json();
      return session.demoAccounts.find((u) => u.role === "student").id;
    });
    const assigned = await cmd(page, "assignForm", [
      { formId, target: "specific_users", targetUserIds: [studentUser], dueDate: "2026-01-31" },
    ]);
    assert.equal(assigned.status, 200, `assign (${assigned.status})`);
    const v1Form = d0.formDocuments.find((f) => f.id === formId);
    const version1 = v1Form.version;
    const blockCount1 = v1Form.blocks.length;

    // Student opens + saves a draft answer.
    await asRole(page, "student");
    const started = await cmd(page, "startFormResponse", [
      { formId, assignmentId: (await data()).formAssignments.find((a) => a.formId === formId)?.id },
    ]);
    assert.equal(started.status, 200, `start response (${started.status}: ${JSON.stringify(started.body).slice(0, 160)})`);
    const sub1 = (await data()).formSubmissions.find((s) => s.formId === formId);
    const blockId = sub1.formSnapshot.blocks.find((b) => b.type === "fill-in").id;
    const saved = await cmd(page, "saveSubmissionDraft", [sub1.id, { [blockId]: "my draft answer" }]);
    assert.equal(saved.status, 200, `save draft (${saved.status})`);

    // ---- B1: editing a PUBLISHED form changes a draft only -------------
    await asRole(page, "coordinator");
    const editPub = await cmd(page, "addFormBlock", [formId, "paragraph"], [uuid()]);
    assert.equal(editPub.status, 200,
      `editing a published form must succeed as a draft edit (got ${editPub.status}: ${JSON.stringify(editPub.body).slice(0, 160)})`);
    const d1 = await data();
    const form = d1.formDocuments.find((f) => f.id === formId);
    assert.equal(form.version, version1, "published version untouched by draft edit");
    assert.equal(form.blocks.length, blockCount1,
      `published blocks unchanged (got ${form.blocks.length}, want ${blockCount1})`);
    assert.ok(form.draftDirty === true, "form exposes 'unpublished changes' flag");
    assert.ok((form.draftBlocks?.length ?? 0) === blockCount1 + 1, `draft has the new block (got ${(form.draftBlocks?.length ?? 0)})`);

    // ---- B4a: publish update — unsubmitted moves to new version --------
    const pub2 = await cmd(page, "publishFormDocument", [formId]);
    assert.equal(pub2.status, 200, `publish update (${pub2.status})`);
    const d2 = await data();
    const form2 = d2.formDocuments.find((f) => f.id === formId);
    assert.equal(form2.version, version1 + 1, "version bumped");
    assert.equal(form2.blocks.length, blockCount1 + 1, "published blocks updated");
    assert.ok(!form2.draftDirty, "draft flag cleared on publish");
    const moved = d2.formSubmissions.find((s) => s.id === sub1.id);
    assert.equal(moved.formSnapshot.version, version1 + 1,
      "unsubmitted response now targets the new version");
    assert.equal(moved.values[blockId], "my draft answer",
      "answer for the unchanged field is kept");

    // ---- B5: assigning again updates due date, no duplicate ------------
    const assign2 = await cmd(page, "assignForm", [
      { formId, target: "specific_users", targetUserIds: [studentUser], dueDate: "2026-02-15" },
    ]);
    assert.equal(assign2.status, 200, `second assign (${assign2.status})`);
    const d3 = await data();
    const rows = d3.formAssignments.filter((a) => a.formId === formId);
    assert.equal(rows.length, 1, `one assignment row per form/person (got ${rows.length})`);
    assert.equal(rows[0].dueDate, "2026-02-15", "due date updated");

    // ---- B2: unpublish hides + blocks on the server --------------------
    const unpub = await cmd(page, "unpublishFormDocument", [formId]);
    assert.equal(unpub.status, 200, `unpublish (${unpub.status})`);
    await asRole(page, "student");
    const saveBlocked = await cmd(page, "saveSubmissionDraft", [sub1.id, { [blockId]: "x" }]);
    assert.equal(saveBlocked.status, 403, "saving blocked while unpublished");
    const submitBlocked = await cmd(page, "submitFormResponse", [sub1.id]);
    assert.equal(submitBlocked.status, 403, "submitting blocked while unpublished");
    const dl = await page.evaluate(async (formId) => {
      const r = await fetch(`/api/forms/${formId}/export?mode=blank`, { method: "GET" });
      return r.status;
    }, formId);
    assert.equal(dl, 403, `download blocked while unpublished (got ${dl})`);
    // Draft values kept: the submission row still exists with its answers.
    const kept = (await data()).formSubmissions.find((s) => s.id === sub1.id);
    assert.ok(kept && kept.values[blockId] === "x" || kept.values[blockId] === "my draft answer",
      "draft answers kept while unpublished");

    // ---- B4b: republish; submitted answers stay on their version -------
    await asRole(page, "coordinator");
    const repub = await cmd(page, "publishFormDocument", [formId]);
    assert.equal(repub.status, 200, `republish (${repub.status})`);
    // Student can work again and submit; the answered version pins.
    await asRole(page, "student");
    const saveAgain = await cmd(page, "saveSubmissionDraft", [sub1.id, { [blockId]: "final answer" }]);
    assert.equal(saveAgain.status, 200, "saving allowed again after republish");
    const submit = await cmd(page, "submitFormResponse", [sub1.id]);
    assert.equal(submit.status, 200, `submit after republish (${submit.status}: ${JSON.stringify(submit.body).slice(0, 160)})`);
    const submitted = (await data()).formSubmissions.find((s) => s.id === sub1.id);
    assert.ok(submitted.status === "submitted", "response submitted");
    const newVersion = submitted.formSnapshot.version;
    assert.equal(newVersion, version1 + 2, "submitted response pinned to the version it answered");

    // ---- B4c: ask to redo (coordinator-only) ---------------------------
    const redoByStudent = await cmd(page, "askToRedo", [sub1.id]);
    assert.equal(redoByStudent.status, 403, "students cannot ask-to-redo");
    await asRole(page, "coordinator");
    const redo = await cmd(page, "askToRedo", [sub1.id]);
    assert.equal(redo.status, 200, `askToRedo (${redo.status}: ${JSON.stringify(redo.body).slice(0, 160)})`);
    const redone = (await data()).formSubmissions.find((s) => s.id === sub1.id);
    assert.ok(redone.status === "needs_revision", "response back with the student");
    assert.deepEqual(Object.keys(redone.values).filter((k) => redone.values[k] !== ""), [],
      "answers cleared for a redo");

    console.log("PUBLISHING PART B PASSED");
  } catch (error) {
    console.error("PUBLISHING PART B FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await app.stop();
  }
})();
