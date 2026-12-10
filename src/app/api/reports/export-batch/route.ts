import { db } from "@/server/database";
import {
  checkOrigin,
  failure,
  HttpError,
  jsonBody,
  requireAccount,
} from "@/server/security";
import { reportContext } from "@/server/reports/service";
import { buildReportWord } from "@/server/reports/word";
import { buildMappedWord } from "@/server/templates/word";
import { getObject } from "@/server/storage/object-store";
import JSZip from "jszip";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Batch export: one ZIP with a separate DOCX per selected student. Shared
 * company/project context is rendered from shared records; every student's
 * personal sections, journals, attendance and evidence stay separate. */
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const account = await requireAccount();
    if (account.role !== "coordinator")
      throw new HttpError(
        403,
        "Only the practicum coordinator runs batch exports.",
      );
    const body = await jsonBody(request);
    const parsed = (body as { studentIds?: unknown })?.studentIds;
    if (
      !Array.isArray(parsed) ||
      !parsed.length ||
      parsed.length > 50 ||
      parsed.some((id) => typeof id !== "string")
    )
      throw new HttpError(400, "Choose up to 50 students to export.");
    const studentIds = [...new Set(parsed as string[])];
    const { data } = await reportContext(account);
    const zip = new JSZip();
    const manifest: Record<string, unknown>[] = [];
    for (const studentId of studentIds) {
      const student = data.students.find((s) => s.id === studentId);
      if (!student) {
        manifest.push({ studentId, status: "skipped: not in your school" });
        continue;
      }
      const owner = await db.portalAccount.findFirst({
        where: { schoolId: account.schoolId, role: "student", profileId: studentId },
      });
      const report = owner
        ? await db.practicumReport.findFirst({
            where: { ownerId: owner.id, schoolId: account.schoolId },
            orderBy: { updatedAt: "desc" },
          })
        : null;
      if (!report) {
        manifest.push({
          student: student.name,
          status: "skipped: no practicum report assigned yet",
        });
        continue;
      }
      const state = JSON.parse(report.stateJson as string) as {
        content: Parameters<typeof buildReportWord>[0];
        binding?: Parameters<typeof buildMappedWord>[1];
      };
      const assets = await db.reportAsset.findMany({
        where: { reportId: report.id, kind: "evidence" },
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      });
      const withBytes = await Promise.all(
        assets.map(async (a) => ({
          ...a,
          bytes: await getObject(a.storageKey),
        })),
      );
      const bytes = state.binding
        ? await buildMappedWord(
            await getObject(
              (await db.practicumTemplateVersion.findUniqueOrThrow({
                where: { id: state.binding.versionId },
              })).wordKey,
            ),
            state.binding,
            state.content,
            data,
            withBytes,
          )
        : await buildReportWord(state.content, data, withBytes);
      const safeName = `${student.studentNumber}_${student.name}`
        .replace(/[^a-zA-Z0-9._-]+/g, "_")
        .slice(0, 120);
      zip.file(`${safeName}.docx`, bytes);
      manifest.push({
        student: student.name,
        studentNumber: student.studentNumber,
        reportId: report.id,
        format: state.binding
          ? `assigned version v${state.binding.number}`
          : "standard format",
        status: "included",
      });
    }
    zip.file(
      "batch-manifest.json",
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          school: data.schoolIdentity.name,
          entries: manifest,
        },
        null,
        2,
      ),
    );
    const bundle = await zip.generateAsync({
      type: "nodebuffer",
      compression: "DEFLATE",
    });
    return new Response(new Uint8Array(bundle), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition":
          "attachment; filename=practicum-reports-batch.zip; filename*=UTF-8''" +
          encodeURIComponent("practicum-reports-batch.zip"),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return failure(e);
  }
}
