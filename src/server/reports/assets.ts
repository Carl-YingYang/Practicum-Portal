import type { PortalAccount } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { reserveStorage, REPORT_STORAGE_BYTES } from "@/server/storage";
import { newObjectKey, putObject, deleteObject } from "@/server/storage/object-store";
import { normalizeImage } from "@/server/storage/normalize-image";
import { studentUploadPolicy } from "@/server/storage/policy";
import JSZip from "jszip";
import { db } from "@/server/database";
import { HttpError } from "@/server/security";
import { lockReport, reportResponse, canWriteSection } from "./service";
export const MAX_ASSET_BYTES = 32 * 1024 * 1024;
export async function uploadReportAsset(
  id: string,
  account: PortalAccount,
  form: FormData,
) {
  const file = form.get("file"),
    revision = Number(form.get("revision")),
    kind = String(form.get("kind")),
    sectionId = String(form.get("sectionId") ?? "");
  if (!(file instanceof File) || file.size > MAX_ASSET_BYTES || !file.size)
    throw new HttpError(
      400,
      "Choose a nonempty PNG, JPEG, PDF or DOCX up to 32 MB.",
    );
  if (!["evidence", "reviewed"].includes(kind))
    throw new HttpError(400, "Unsupported upload type.");
  if (account.role === "student" && kind === "evidence") {
    const policy = studentUploadPolicy();
    if (!policy.imagesEnabled || policy.maxImages <= 0)
      throw new HttpError(
        403,
        "Student evidence uploads are disabled. Add a written image placeholder instead. Grammarian-reviewed Word files can still be returned through the exported version.",
      );
  }
  let bytes: Buffer = Buffer.from(await file.arrayBuffer()),
    mime = "",
    width: number | null = null,
    height: number | null = null;
  if (bytes.subarray(0, 5).toString() === "%PDF-") mime = "application/pdf";
  else if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    try {
      const zip = await JSZip.loadAsync(bytes);
      if (!zip.file("word/document.xml") || !zip.file("[Content_Types].xml"))
        throw new Error();
      mime =
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    } catch {
      throw new HttpError(400, "Choose a valid Word DOCX file.");
    }
  } else {
    try {
      const normalized = await normalizeImage(bytes);
      bytes = normalized.bytes;
      mime = normalized.mime;
      width = normalized.width;
      height = normalized.height;
    } catch {
      throw new HttpError(
        400,
        "Unsupported or damaged image. Use PNG, JPEG, PDF or DOCX.",
      );
    }
  }
  if (bytes.length > MAX_ASSET_BYTES)
    throw new HttpError(400, "Normalized image exceeds 32 MB.");
  if (kind === "reviewed" && !mime.includes("wordprocessingml"))
    throw new HttpError(400, "Upload the grammarian-reviewed DOCX.");
  const contentHash = createHash("sha256").update(bytes).digest("hex");
  const ext =
    mime === "image/png"
      ? "png"
      : mime === "image/jpeg"
        ? "jpg"
        : mime === "application/pdf"
          ? "pdf"
          : "docx";
  const name =
    file.name
      .replace(/[^\p{L}\p{N} ._-]/gu, "_")
      .slice(0, 150)
      .replace(/\.[^.]*$/, "") +
    "." +
    ext;
  // Bytes live in the private bucket; the database row keeps metadata only.
  // The upload happens first and is removed again when the transaction fails.
  const storageKey = newObjectKey(account.schoolId, `report-${id}`, ext);
  let duplicate = false;
  try {
    await putObject(storageKey, bytes, mime);
    await db.$transaction(async (tx) => {
      const r = await lockReport(tx, id, account, revision);
      if (!r.canEdit)
        throw new HttpError(403, "Only the author/coordinator uploads evidence.");
      if (
        r.actor.role === "student" &&
        kind === "evidence" &&
        !studentUploadPolicy().imagesEnabled
      )
        throw new HttpError(
          403,
          "Student evidence uploads are disabled. Add a written image placeholder instead. Grammarian-reviewed Word files can still be returned through the exported version.",
        );
      if (
        kind === "evidence" &&
        r.state.binding &&
        !canWriteSection(r, sectionId)
      )
        throw new HttpError(
          403,
          "Upload evidence to your own assigned sections only.",
        );
      if (kind === "reviewed" && r.actor.role === "supervisor")
        throw new HttpError(
          403,
          "Only the author/coordinator uploads grammarian revisions.",
        );
      if (
        kind === "evidence" &&
        !r.state.content.sections.some((s) => s.id === sectionId)
      )
        throw new HttpError(400, "Choose a report section.");
      if (
        kind === "reviewed" &&
        !r.state.versions.some((v) => v.id === sectionId)
      )
        throw new HttpError(
          400,
          "Choose the exported version that was reviewed.",
        );
      if (
        await tx.reportAsset.findFirst({
          where: { reportId: id, sectionId, kind, contentHash },
        })
      ) {
        duplicate = true;
        return;
      }
      if (r.actor.role === "student") {
        const policy = studentUploadPolicy();
        if (kind === "evidence") {
          if (!policy.imagesEnabled || policy.maxImages <= 0)
            throw new HttpError(
              403,
              "Student evidence uploads are disabled. Add a written image placeholder instead. Grammarian-reviewed Word files can still be returned through the exported version.",
            );
          const images = await tx.reportAsset.count({
            where: {
              report: { ownerId: account.id, schoolId: account.schoolId },
              kind: "evidence",
              mime: { startsWith: "image/" },
            },
          });
          if (images >= policy.maxImages)
            throw new HttpError(
              413,
              "Student image limit reached. Remove unused images to upload new ones; saved files are retained.",
            );
        }
        const usage = await tx.reportAsset.aggregate({
          where: {
            report: { ownerId: account.id, schoolId: account.schoolId },
            kind: { in: ["evidence", "reviewed"] },
          },
          _sum: { size: true },
        });
        if ((usage._sum.size ?? 0) + bytes.length > policy.limitBytes)
          throw new HttpError(
            413,
            "Student upload budget reached. Remove unused evidence or ask the coordinator; saved files are retained.",
          );
      }
      await reserveStorage(tx, account.schoolId, bytes.length);
      const totals = await tx.reportAsset.aggregate({
        where: { reportId: id },
        _sum: { size: true },
        _count: true,
      });
      if (
        totals._count >= 200 ||
        (totals._sum.size ?? 0) + bytes.length > REPORT_STORAGE_BYTES
      )
        throw new HttpError(
          400,
          "Report storage limit reached (200 files / 100 MB).",
        );
      await tx.reportAsset.create({
        data: {
          id: randomUUID(),
          reportId: id,
          name,
          mime,
          kind,
          sectionId,
          contentHash,
          storageKey,
          width,
          height,
          size: bytes.length,
          order: await tx.reportAsset.count({
            where: { reportId: id, kind: "evidence", sectionId },
          }),
        },
      });
      const section = r.state.content.sections.find((s) => s.id === sectionId);
      if (section) {
        section.status = "draft";
        section.reviewedAt = null;
      }
      await tx.practicumReport.update({
        where: { id },
        data: { stateJson: JSON.stringify(r.state) },
      });
    });
  } catch (error) {
    await deleteObject(storageKey);
    throw error;
  }
  if (duplicate) await deleteObject(storageKey);
  return reportResponse(id, account);
}
export async function updateAsset(
  id: string,
  account: PortalAccount,
  input: {
    revision: number;
    assetId: string;
    remove?: boolean;
    caption?: string;
    rotation?: number;
    order?: number;
  },
) {
  const removedKeys: string[] = [];
  await db.$transaction(async (tx) => {
    const r = await lockReport(tx, id, account, input.revision);
    if (!r.canEdit)
      throw new HttpError(403, "Only the author/coordinator changes evidence.");
    const asset = await tx.reportAsset.findFirst({
      where: { id: input.assetId, reportId: id },
    });
    if (!asset || asset.kind !== "evidence")
      throw new HttpError(
        400,
        "Exported and reviewed documents are retained unchanged.",
      );
    if (r.state.binding && !canWriteSection(r, asset.sectionId))
      throw new HttpError(
        403,
        "Change evidence in your own assigned sections only.",
      );
    if (
      input.caption !== undefined &&
      (typeof input.caption !== "string" || input.caption.length > 1000)
    )
      throw new HttpError(400, "Caption is too long.");
    if (
      input.rotation !== undefined &&
      ![0, 90, 180, 270].includes(input.rotation)
    )
      throw new HttpError(400, "Use quarter-turn rotation.");
    if (
      input.order !== undefined &&
      (!Number.isInteger(input.order) || input.order < 0 || input.order > 10000)
    )
      throw new HttpError(400, "Invalid evidence order.");
    if (input.remove) {
      await tx.reportAsset.delete({ where: { id: asset.id } });
      removedKeys.push(asset.storageKey);
    } else
      await tx.reportAsset.update({
        where: { id: asset.id },
        data: { caption: input.caption, rotation: input.rotation },
      });
    if (input.order !== undefined && !input.remove) {
      const siblings = await tx.reportAsset.findMany({
        where: { reportId: id, kind: "evidence", sectionId: asset.sectionId },
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      });
      const from = siblings.findIndex((a) => a.id === asset.id);
      siblings.splice(from, 1);
      siblings.splice(Math.min(input.order, siblings.length), 0, asset);
      for (const [index, sibling] of siblings.entries())
        await tx.reportAsset.update({
          where: { id: sibling.id },
          data: { order: index },
        });
    }
    const section = r.state.content.sections.find(
      (s) => s.id === asset.sectionId,
    );
    if (section) {
      section.status = "draft";
      section.reviewedAt = null;
    }
    await tx.practicumReport.update({
      where: { id },
      data: { stateJson: JSON.stringify(r.state) },
    });
  });
  for (const key of removedKeys) await deleteObject(key);
  return reportResponse(id, account);
}
