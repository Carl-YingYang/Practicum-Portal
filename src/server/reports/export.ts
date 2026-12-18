import type { PortalAccount } from "@prisma/client";
import { randomUUID } from "node:crypto";
import JSZip from "jszip";
import { db } from "@/server/database";
import { HttpError } from "@/server/security";
import {
  lockReport,
  reportResponse,
  reportFingerprint,
  sourceFingerprint,
} from "./service";
import { buildMappedWord } from "@/server/templates/word";
import { buildReportWord } from "./word";
import { reserveStorage, REPORT_STORAGE_BYTES } from "@/server/storage";
import {
  newObjectKey,
  putObject,
  deleteObject,
  getObject,
} from "@/server/storage/object-store";
import { reportChecks } from "@/domain/reports/checks";
export async function exportReport(
  id: string,
  account: PortalAccount,
  input: { revision: number; sectionIds?: string[]; allowIncomplete?: boolean },
) {
  const uploadedKeys: string[] = [];
  try {
    await db.$transaction(
      async (tx) => {
        const r = await lockReport(tx, id, account, input.revision);
        if (!r.canEdit || r.actor.role === "supervisor")
          throw new HttpError(
            403,
            "Only the report author/coordinator creates export versions.",
          );
        if (
          input.sectionIds &&
          (!Array.isArray(input.sectionIds) ||
            !input.sectionIds.length ||
            input.sectionIds.some(
              (sectionId) =>
                typeof sectionId !== "string" ||
                !r.state.content.sections.some(
                  (s) => s.id === sectionId && s.included,
                ),
            ))
        )
          throw new HttpError(400, "Choose included report sections.");
        const assetRows = await tx.reportAsset.findMany({
          where: { reportId: id, kind: "evidence" },
          orderBy: [{ order: "asc" }, { createdAt: "asc" }],
        });
        // Evidence bytes come from the private bucket for embedding and the ZIP.
        const assets = await Promise.all(
          assetRows.map(async (a) => ({ ...a, bytes: await getObject(a.storageKey) })),
        );
        const selectedContent = {
          ...r.state.content,
          sections: r.state.content.sections.filter(
            (s) => !input.sectionIds || input.sectionIds.includes(s.id),
          ),
        };
        const checks = reportChecks(
          selectedContent,
          r.data,
          assets.map((a) => ({ ...a, kind: "evidence" as const })),
          r.state.binding,
        );
        const bound = sourceFingerprint(
          r.state.content,
          r.data,
          r.state.binding,
        );
        for (const s of selectedContent.sections.filter(
          (s) =>
            s.included &&
            s.status === "reviewed" &&
            ["journals", "forms", "attendance"].includes(s.kind),
        ))
          if (s.reviewedSource !== bound)
            checks.push(
              `${s.title}: linked records changed since review; reopen and review this section.`,
            );
        if (checks.length && !input.allowIncomplete)
          throw new HttpError(
            409,
            "Review the report checklist or explicitly export a draft.",
          );
        const fingerprint = reportFingerprint(
          r.state.content,
          r.data,
          assets,
          r.state.binding,
        );
        const selectedIds = selectedContent.sections
          .filter((s) => s.included)
          .map((s) => s.id);
        const previous = r.state.versions.find(
          (v) =>
            v.sourceFingerprint === fingerprint &&
            JSON.stringify(v.sectionIds) === JSON.stringify(selectedIds),
        );
        if (
          previous &&
          (await tx.reportAsset.count({
            where: { reportId: id, sectionId: previous.id, kind: "export" },
          })) === 2
        )
          return;
        const versionId = randomUUID(),
          number = r.state.versions.length + 1;
        const version = r.state.binding
          ? await tx.practicumTemplateVersion.findUnique({
              where: { id: r.state.binding.versionId },
            })
          : null;
        const binding = r.state.binding;
        if (binding && !version)
          throw new HttpError(409, "Assigned Word format is unavailable.");
        const templateBytes = version
          ? await getObject(version.wordKey)
          : null;
        const bytes =
          version && templateBytes && binding
            ? await buildMappedWord(
                templateBytes,
                binding,
                r.state.content,
                r.data,
                assets,
                input.sectionIds,
              )
            : await buildReportWord(
                r.state.content,
                r.data,
                assets,
                input.sectionIds,
                { includePending: input.allowIncomplete === true },
              );
        const name = `practicum-report-v${number}.docx`;
        const zip = new JSZip();
        zip.file(name, bytes);
        const selectedAssets = assets.filter((a) =>
          selectedContent.sections.some(
            (s) => s.id === a.sectionId && s.included,
          ),
        );
        for (const a of selectedAssets)
          zip.file(`evidence/${a.id.slice(0, 8)}-${a.name}`, a.bytes);
        zip.file(
          "REPORT-README.txt",
          "Open the DOCX in Microsoft Word. Update the table of contents (References > Update Table). Evidence files are original uploads; PDFs and DOCX attachments remain separate. Wet signatures and grammarian review are performed outside the portal. Draft/review statuses describe saved portal records, not signature validity.\n\n" +
            checks.join("\n"),
        );
        zip.file(
          "report-manifest.json",
          JSON.stringify(
            {
              version: number,
              template: r.state.binding,
              revision: input.revision,
              sourceFingerprint: fingerprint,
              content: selectedContent,
              assets: selectedAssets.map((a) => ({
                name: a.name,
                sectionId: a.sectionId,
                caption: a.caption,
                rotation: a.rotation,
              })),
              checks,
            },
            null,
            2,
          ),
        );
        const bundle = await zip.generateAsync({
          type: "nodebuffer",
          compression: "DEFLATE",
        });
        await reserveStorage(tx, account.schoolId, bytes.length + bundle.length);
        const totals = await tx.reportAsset.aggregate({
          where: { reportId: id },
          _sum: { size: true },
          _count: true,
        });
        if (
          totals._count + 2 > 200 ||
          (totals._sum.size ?? 0) + bytes.length + bundle.length >
            REPORT_STORAGE_BYTES
        )
          throw new HttpError(
            400,
            "Report storage limit reached. Start a separate report to retain more exports.",
          );
        // Generated files are stored as objects with metadata rows, like uploads.
        const files = [
          {
            name,
            mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            bytes,
          },
          {
            name: `practicum-report-v${number}-with-evidence.zip`,
            mime: "application/zip",
            bytes: bundle,
          },
        ];
        const rows: { storageKey: string; mime: string; size: number }[] = [];
        for (const a of files) {
          const storageKey = newObjectKey(
            account.schoolId,
            `report-${id}`,
            a.mime === "application/zip" ? "zip" : "docx",
          );
          await putObject(storageKey, new Uint8Array(a.bytes), a.mime);
          uploadedKeys.push(storageKey);
          rows.push({ storageKey, mime: a.mime, size: a.bytes.length });
        }
        for (const [index, a] of files.entries())
          await tx.reportAsset.create({
            data: {
              id: randomUUID(),
              reportId: id,
              sectionId: versionId,
              kind: "export",
              name: a.name,
              mime: a.mime,
              storageKey: rows[index].storageKey,
              size: rows[index].size,
            },
          });
        r.state.versions.push({
          id: versionId,
          number,
          revision: input.revision,
          sourceFingerprint: fingerprint,
          sectionIds: selectedContent.sections
            .filter((s) => s.included)
            .map((s) => s.id),
          createdAt: new Date().toISOString(),
        });
        await tx.practicumReport.update({
          where: { id },
          data: { stateJson: JSON.stringify(r.state) },
        });
      },
      { maxWait: 10000, timeout: 60000 },
    );
  } catch (error) {
    for (const key of uploadedKeys) await deleteObject(key);
    throw error;
  }
  return reportResponse(id, account);
}
