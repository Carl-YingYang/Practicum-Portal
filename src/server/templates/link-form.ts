import type { PortalAccount } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { reserveStorage } from "@/server/storage";
import { db } from "@/server/database";
import { HttpError } from "@/server/security";
import { lockDraft, professor, templateResponse } from "./service";
import { templateSchema } from "@/domain/templates/model";
import { syncWordSlots } from "./word";
import {
  newObjectKey,
  putObject,
  deleteObject,
  getObject,
} from "@/server/storage/object-store";
const schema = z
  .object({
    revision: z.number().int().nonnegative(),
    formId: z.string().min(1),
    sectionKey: z.string().optional(),
    title: z.string().trim().min(1).max(200),
    respondent: z.enum(["student", "supervisor"]),
    required: z.boolean(),
  })
  .strict();
const WORD_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export async function linkForm(
  id: string,
  account: PortalAccount,
  input: unknown,
) {
  const parsed = schema.safeParse(input);
  if (!parsed.success)
    throw new HttpError(
      400,
      "Choose the form, destination section and respondent.",
    );
  let newKey = "";
  let replacedKey = "";
  try {
    await db.$transaction(
      async (tx) => {
        const r = await lockDraft(id, account, parsed.data.revision, tx);
        const { data } = await professor(account, tx);
        const form = data.formDocuments.find(
          (f) =>
            f.id === parsed.data.formId && f.status === "published" && !f.origin,
        );
        if (!form)
          throw new HttpError(
            400,
            "Publish a library form first. Existing assignments keep their saved rubric.",
          );
        const content = templateSchema.parse(JSON.parse(r.draftJson));
        const found = content.sections.find(
          (s) => s.key === parsed.data.sectionKey,
        );
        if (parsed.data.sectionKey && !found)
          throw new HttpError(
            409,
            "The destination section changed. Reload and choose again.",
          );
        if (found && found.kind !== "forms")
          throw new HttpError(
            400,
            "Choose a form section or create a new one; written answers cannot be replaced by this action.",
          );
        const section = found ?? {
          key: `form_${randomUUID().slice(0, 8)}`,
          title: parsed.data.title,
          instructions:
            form.description ||
            "Complete the linked form, then send it for review.",
          kind: "forms" as const,
          respondent: parsed.data.respondent,
          required: parsed.data.required,
          pageBreak: true,
          formIds: [],
        };
        if (!found) content.sections.push(section);
        section.respondent = parsed.data.respondent;
        section.required = parsed.data.required;
        if (!section.formIds.includes(form.id)) section.formIds.push(form.id);
        const checked = templateSchema.parse(content);
        const previousWord = r.wordKey ? await getObject(r.wordKey) : null;
        const word = previousWord
          ? await syncWordSlots(
              previousWord,
              checked.sections.map((s) => s.key),
              checked.allowStudentExtras,
            )
          : null;
        if (word)
          await reserveStorage(
            tx,
            account.schoolId,
            word.length - (r.wordSize ?? previousWord?.length ?? 0),
          );
        if (word) {
          newKey = newObjectKey(account.schoolId, `template-${id}`, "docx");
          await putObject(newKey, new Uint8Array(word), WORD_MIME);
        }
        await tx.practicumTemplate.update({
          where: { id },
          data: {
            draftJson: JSON.stringify(checked),
            ...(word && newKey
              ? { wordKey: newKey, wordSize: word.length }
              : {}),
          },
        });
        if (word && newKey && r.wordKey) replacedKey = r.wordKey;
      },
      { timeout: 30000 },
    );
  } catch (error) {
    // The transaction rolled back: only the freshly uploaded object is orphaned.
    if (newKey) await deleteObject(newKey);
    throw error;
  }
  if (replacedKey) await deleteObject(replacedKey);
  return templateResponse(id, account);
}
