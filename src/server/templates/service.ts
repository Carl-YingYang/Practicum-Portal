import type { PortalAccount, Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { db } from "@/server/database";
import { HttpError } from "@/server/security";
import { reportContext, loadReport } from "@/server/reports/service";
import {
  pilotContent,
  starterContent,
  templateSchema,
  templateErrors,
  type TemplateContent,
} from "@/domain/templates/model";
import { reserveStorage } from "@/server/storage";
import {
  newObjectKey,
  putObject,
  deleteObject,
  getObject,
} from "@/server/storage/object-store";
import { pinPublishedForms } from "./published-forms";
import { inspectTemplateWord } from "./word";
type Database = Prisma.TransactionClient;
export async function professor(account: PortalAccount, tx: Database = db) {
  const ctx = await reportContext(account, tx);
  if (ctx.actor.role !== "coordinator")
    throw new HttpError(
      403,
      "Only the professor/coordinator manages official templates and assignments.",
    );
  return ctx;
}
export async function draft(
  id: string,
  account: PortalAccount,
  tx: Database = db,
) {
  await professor(account, tx);
  const record = await tx.practicumTemplate.findFirst({
    where: { id, schoolId: account.schoolId },
  });
  if (!record) throw new HttpError(404, "Template not found.");
  return record;
}
export async function lockDraft(
  id: string,
  account: PortalAccount,
  revision: number,
  tx: Database,
) {
  if (!Number.isInteger(revision) || revision < 0)
    throw new HttpError(400, "Supply the saved template revision.");
  const record = await draft(id, account, tx);
  if (record.archived)
    throw new HttpError(
      409,
      "Archived templates cannot be changed or assigned.",
    );
  if (
    !(
      await tx.practicumTemplate.updateMany({
        where: { id, revision },
        data: { revision: { increment: 1 } },
      })
    ).count
  )
    throw new HttpError(
      409,
      "Template changed in another session. Reload before merging your edits.",
    );
  return record;
}
export async function listTemplates(account: PortalAccount) {
  await professor(account);
  const records = await db.practicumTemplate.findMany({
    where: { schoolId: account.schoolId },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      draftJson: true,
      revision: true,
      archived: true,
      versions: {
        orderBy: { number: "desc" },
        take: 1,
        select: { number: true },
      },
    },
  });
  return {
    templates: records.map((r) => ({
      id: r.id,
      title: (JSON.parse(r.draftJson) as TemplateContent).title,
      revision: r.revision,
      archived: r.archived,
      latestVersion: r.versions[0]?.number ?? null,
    })),
  };
}
export async function templateResponse(id: string, account: PortalAccount) {
  const r = await draft(id, account);
  const wordBytes = r.wordKey ? await getObject(r.wordKey) : null;
  const info = wordBytes
    ? await inspectTemplateWord(wordBytes, false)
    : { slots: [], preview: [] };
  const versions = await db.practicumTemplateVersion.findMany({
    where: { templateId: id },
    select: {
      id: true,
      number: true,
      schemaJson: true,
      publishedAt: true,
      _count: { select: { assignments: true } },
    },
    orderBy: { number: "desc" },
  });
  return {
    id,
    revision: r.revision,
    content: JSON.parse(r.draftJson) as TemplateContent,
    archived: r.archived,
    wordName: r.wordName,
    exampleName: r.exampleName,
    ...info,
    versions: versions.map((v) => ({
      id: v.id,
      number: v.number,
      title: (JSON.parse(v.schemaJson) as TemplateContent).title,
      publishedAt: v.publishedAt.toISOString(),
      assignments: v._count.assignments,
    })),
  };
}
export async function createTemplate(
  account: PortalAccount,
  id: string = randomUUID(),
  starter?: string,
) {
  await professor(account);
  const starterContentValue = starter ? starterContent(starter) : null;
  const bytes = await readFile(
    join(process.cwd(), "public/templates/practicum-pilot.docx"),
  );
  const wordKey = newObjectKey(account.schoolId, `template-${id}`, "docx");
  await putObject(wordKey, new Uint8Array(bytes), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  try {
    await db.$transaction(async (tx) => {
      await reserveStorage(tx, account.schoolId, bytes.length);
      await tx.practicumTemplate.create({
        data: {
          id,
          schoolId: account.schoolId,
          ownerId: account.id,
          draftJson: JSON.stringify(starterContentValue ?? pilotContent()),
          wordName: "practicum-pilot.docx",
          wordKey,
          wordSize: bytes.length,
        },
      });
    });
  } catch (error) {
    await deleteObject(wordKey);
    throw error;
  }
  return templateResponse(id, account);
}
export async function updateTemplate(
  id: string,
  account: PortalAccount,
  input: unknown,
) {
  const parsed = z
    .object({
      revision: z.number().int().nonnegative(),
      content: templateSchema,
    })
    .strict()
    .safeParse(input);
  if (!parsed.success)
    throw new HttpError(400, "Invalid template settings or sections.");
  const keys = parsed.data.content.sections.map((s) => s.key);
  if (new Set(keys).size !== keys.length)
    throw new HttpError(400, "Section keys must be unique.");
  await db.$transaction(async (tx) => {
    await lockDraft(id, account, parsed.data.revision, tx);
    await tx.practicumTemplate.update({
      where: { id },
      data: { draftJson: JSON.stringify(parsed.data.content) },
    });
  });
  return templateResponse(id, account);
}
export async function uploadTemplate(
  id: string,
  account: PortalAccount,
  form: FormData,
) {
  const file = form.get("file"),
    kind = form.get("kind"),
    revision = Number(form.get("revision"));
  if (!(file instanceof File) || !["word", "example"].includes(String(kind)))
    throw new HttpError(
      400,
      "Choose a blank format or separate filled example DOCX.",
    );
  const bytes = new Uint8Array(await file.arrayBuffer());
  await inspectTemplateWord(bytes, kind === "word");
  const name =
    file.name
      .replace(/[^\p{L}\p{N} ._-]/gu, "_")
      .slice(0, 150)
      .replace(/\.[^.]*$/, "") + ".docx";
  const mime =
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const replacedKeys: string[] = [];
  let newKey = "";
  try {
    await db.$transaction(async (tx) => {
      const r = await lockDraft(id, account, revision, tx);
      const previousSize =
        kind === "word" ? (r.wordSize ?? 0) : (r.exampleSize ?? 0);
      await reserveStorage(tx, account.schoolId, bytes.length - previousSize);
      newKey = newObjectKey(account.schoolId, `template-${id}`, "docx");
      await putObject(newKey, bytes, mime);
      const previousKey = kind === "word" ? r.wordKey : r.exampleKey;
      if (previousKey) replacedKeys.push(previousKey);
      await tx.practicumTemplate.update({
        where: { id },
        data:
          kind === "word"
            ? { wordKey: newKey, wordSize: bytes.length, wordName: name }
            : {
                exampleKey: newKey,
                exampleSize: bytes.length,
                exampleName: name,
              },
      });
    });
  } catch (error) {
    if (newKey) await deleteObject(newKey);
    throw error;
  }
  for (const key of replacedKeys) await deleteObject(key);
  return templateResponse(id, account);
}
export async function publishTemplate(
  id: string,
  account: PortalAccount,
  revision: number,
) {
  const versionKeys: string[] = [];
  try {
    await db.$transaction(
      async (tx) => {
        const r = await lockDraft(id, account, revision, tx),
          content = templateSchema.parse(JSON.parse(r.draftJson));
        if (!r.wordKey || !r.wordName)
          throw new HttpError(400, "Upload a mapped blank Word format first.");
        const wordBytes = await getObject(r.wordKey);
        const exampleBytes = r.exampleKey
          ? await getObject(r.exampleKey)
          : null;
        const info = await inspectTemplateWord(wordBytes),
          errors = templateErrors(content, info.slots);
        const { data } = await professor(account, tx);
        for (const s of content.sections) {
          if (s.kind === "forms" && !s.formIds.length)
            errors.push(
              `${s.title}: link at least one published form before publishing this format.`,
            );
          if (s.kind !== "forms" && s.formIds.length)
            errors.push(`${s.title}: only form sections can link forms.`);
          if (s.formIds.length && s.respondent === "coordinator")
            errors.push(
              `${s.title}: linked forms support student or supervisor respondents.`,
            );
          for (const fid of s.formIds)
            if (
              !data.formDocuments.some(
                (f) => f.id === fid && f.status === "published",
              )
            )
              errors.push(`${s.title}: select published forms.`);
        }
        if (errors.length) throw new HttpError(400, errors.join(" "));
        const { buildFormatSample } = await import("./preflight");
        const checked = await buildFormatSample(wordBytes, content, data);
        if (checked.errors.length)
          throw new HttpError(400, checked.errors.join(" "));
        const latest = await tx.practicumTemplateVersion.findFirst({
          where: { templateId: id },
          orderBy: { number: "desc" },
          select: { number: true },
        });
        await reserveStorage(
          tx,
          account.schoolId,
          (r.wordSize ?? wordBytes.length) +
            (r.exampleSize ?? exampleBytes?.length ?? 0),
        );
        const versionId = randomUUID();
        const mime =
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        // Published versions snapshot their own immutable copies of the files.
        const wordKey = newObjectKey(
          account.schoolId,
          `version-${versionId}`,
          "docx",
        );
        await putObject(wordKey, wordBytes, mime);
        versionKeys.push(wordKey);
        const exampleKey = exampleBytes
          ? newObjectKey(account.schoolId, `version-${versionId}`, "docx")
          : null;
        if (exampleBytes && exampleKey) {
          await putObject(exampleKey, exampleBytes, mime);
          versionKeys.push(exampleKey);
        }
        const pinned = await pinPublishedForms(
          tx,
          account,
          content,
          id,
          versionId,
        );
        await tx.practicumTemplateVersion.create({
          data: {
            id: versionId,
            templateId: id,
            number: (latest?.number ?? 0) + 1,
            schemaJson: JSON.stringify(pinned),
            wordKey,
            wordSize: wordBytes.length,
            wordName: r.wordName,
            exampleKey,
            exampleSize: exampleBytes?.length ?? null,
            exampleName: r.exampleName,
          },
        });
      },
      { timeout: 30000 },
    );
  } catch (error) {
    for (const key of versionKeys) await deleteObject(key);
    throw error;
  }
  return templateResponse(id, account);
}
export async function templateFile(
  id: string,
  account: PortalAccount,
  kind: string,
  versionId?: string,
) {
  if (!["word", "example"].includes(kind))
    throw new HttpError(400, "Choose a format or example.");
  const mime =
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (versionId) {
    const version = await db.practicumTemplateVersion.findFirst({
      where: {
        id: versionId,
        templateId: id,
        template: { schoolId: account.schoolId },
      },
    });
    if (!version) throw new HttpError(404, "Version not found.");
    const { actor } = await reportContext(account);
    if (actor.role !== "coordinator") {
      const assignments = await db.practicumAssignment.findMany({
        where: { versionId },
        select: { reportId: true },
      });
      let allowed = false;
      for (const a of assignments) {
        try {
          await loadReport(a.reportId, account);
          allowed = true;
          break;
        } catch {
          /* Another student's assignment. */
        }
      }
      if (!allowed)
        throw new HttpError(403, "This version is not assigned to you.");
    }
    const key = kind === "word" ? version.wordKey : version.exampleKey,
      name = kind === "word" ? version.wordName : version.exampleName;
    if (!key || !name)
      throw new HttpError(404, "No separate example has been uploaded.");
    return { bytes: await getObject(key), name, key, mime };
  }
  const r = await draft(id, account),
    key = kind === "word" ? r.wordKey : r.exampleKey,
    name = kind === "word" ? r.wordName : r.exampleName;
  if (!key || !name) throw new HttpError(404, "File not found.");
  return { bytes: await getObject(key), name, key, mime };
}
export async function archiveTemplate(
  id: string,
  account: PortalAccount,
  revision: number,
) {
  await db.$transaction(async (tx) => {
    await lockDraft(id, account, revision, tx);
    await tx.practicumTemplate.update({
      where: { id },
      data: { archived: true },
    });
  });
  return templateResponse(id, account);
}

export async function syncTemplateLayout(
  id: string,
  account: PortalAccount,
  revision: number,
) {
  let newKey = "";
  const replacedKeys: string[] = [];
  try {
    await db.$transaction(
      async (tx) => {
        const r = await lockDraft(id, account, revision, tx),
          content = templateSchema.parse(JSON.parse(r.draftJson));
        if (!r.wordKey)
          throw new HttpError(400, "Upload a blank format first.");
        const wordBytes = await getObject(r.wordKey);
        const { syncWordSlots } = await import("./word");
        const bytes = await syncWordSlots(
          wordBytes,
          content.sections.map((s) => s.key),
          content.allowStudentExtras,
        );
        await reserveStorage(
          tx,
          account.schoolId,
          bytes.length - (r.wordSize ?? wordBytes.length),
        );
        newKey = newObjectKey(account.schoolId, `template-${id}`, "docx");
        await putObject(
          newKey,
          new Uint8Array(bytes),
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        );
        replacedKeys.push(r.wordKey);
        await tx.practicumTemplate.update({
          where: { id },
          data: { wordKey: newKey, wordSize: bytes.length },
        });
      },
      { timeout: 30000 },
    );
  } catch (error) {
    if (newKey) await deleteObject(newKey);
    throw error;
  }
  for (const key of replacedKeys) await deleteObject(key);
  return templateResponse(id, account);
}
export async function publishedTemplate(
  id: string,
  versionId: string,
  account: PortalAccount,
) {
  await professor(account);
  const v = await db.practicumTemplateVersion.findFirst({
    where: {
      id: versionId,
      templateId: id,
      template: { schoolId: account.schoolId },
    },
  });
  if (!v) throw new HttpError(404, "Published version not found.");
  return {
    id: v.id,
    number: v.number,
    content: templateSchema.parse(JSON.parse(v.schemaJson)),
  };
}
