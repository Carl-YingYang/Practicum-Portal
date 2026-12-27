import { db } from "@/server/database";
import {
  checkOrigin,
  failure,
  requireAccount,
} from "@/server/security";
import { dbRateLimit } from "@/server/rate-limit";
import { getObject } from "@/server/storage/object-store";
import JSZip from "jszip";
import type { PortalData } from "@/domain/portal/snapshot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function csv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "";
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const escape = (value: unknown) => {
    const text = value === undefined || value === null ? "" : String(value);
    // Guard against CSV formula injection in spreadsheet apps.
    const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  return [
    keys.map((k) => escape(k)).join(","),
    ...rows.map((row) => keys.map((k) => escape(row[k])).join(",")),
  ].join("\n");
}

/** Coordinator-only end-of-term backup: one ZIP with CSV + JSON of accounts,
 * links, attendance, journals, evaluations and every uploaded form file.
 * Password hashes, sessions and tokens are NEVER included. The archive is
 * streamed once; if the host rejects large responses the export splits by
 * re-running with ?part=2 (files only). */
export async function GET(request: Request) {
  try {
    checkOrigin(request);
    await dbRateLimit(request, "backup", 5, 15 * 60 * 1000);
    const account = await requireAccount();
    if (account.role !== "coordinator")
      return Response.json(
        { error: "Only the practicum coordinator can download the backup." },
        { status: 403 },
      );
    const filesOnly = new URL(request.url).searchParams.get("part") === "files";
    const school = await db.portalSchool.findUnique({
      where: { id: account.schoolId },
    });
    if (!school)
      return Response.json(
        { error: "School records are unavailable." },
        { status: 503 },
      );
    const data = JSON.parse(school.stateJson) as PortalData & {
      activity?: unknown[];
    };
    const zip = new JSZip();
    const stamp = new Date().toISOString().slice(0, 10);

    if (!filesOnly) {
      const accounts = await db.portalAccount.findMany({
        where: { schoolId: account.schoolId },
        select: {
          id: true,
          email: true,
          role: true,
          status: true,
          mustChangePassword: true,
          profileId: true,
          isDemo: true,
        },
      });
      const invitations = await db.portalInvitation.findMany({
        where: { schoolId: account.schoolId },
        select: {
          email: true,
          role: true,
          usedAt: true,
          expiresAt: true,
          createdAt: true,
        },
      });
      const linkRequests = await db.portalLinkRequest.findMany({
        where: { schoolId: account.schoolId },
        select: {
          studentId: true,
          supervisorId: true,
          status: true,
          createdAt: true,
          decidedAt: true,
        },
      });
      zip.file(
        "accounts.json",
        JSON.stringify({ accounts, invitations, linkRequests }, null, 2),
      );
      zip.file("accounts.csv", csv(accounts as never));
      zip.file("links.json", JSON.stringify({ invitations, linkRequests }, null, 2));
      zip.file("attendance.json", JSON.stringify(data.timeLogs, null, 2));
      zip.file("attendance.csv", csv(data.timeLogs as never));
      zip.file("journals.json", JSON.stringify(data.journals, null, 2));
      zip.file("journals.csv", csv(data.journals as never));
      zip.file(
        "evaluations.json",
        JSON.stringify({ evaluations: data.evaluations, sheets: data.evaluationSheets }, null, 2),
      );
      zip.file("students.json", JSON.stringify(data.students, null, 2));
      zip.file("supervisors.json", JSON.stringify(data.supervisors, null, 2));
      zip.file("companies.json", JSON.stringify(data.companies, null, 2));
      zip.file(
        "forms.json",
        JSON.stringify(
          {
            formDocuments: data.formDocuments ?? [],
            formAssignments: data.formAssignments ?? [],
            formSubmissions: data.formSubmissions ?? [],
          },
          null,
          2,
        ),
      );
    }

    // Uploaded form files (private storage) under files/.
    const formFiles = await db.portalFormFile.findMany({
      where: { schoolId: account.schoolId },
      include: { returns: true },
    });
    const manifest: Record<string, unknown>[] = [];
    for (const file of formFiles) {
      manifest.push({
        id: file.id,
        title: file.title,
        audience: file.audience,
        needsReturn: file.needsReturn,
        createdAt: file.createdAt,
        original: file.fileName,
      });
      try {
        zip.file(`files/forms/${file.id}-${file.fileName}`, await getObject(file.storageKey));
      } catch {
        manifest[manifest.length - 1].missing = true;
      }
      for (const ret of file.returns) {
        manifest.push({
          id: ret.id,
          fileId: file.id,
          title: file.title,
          userId: ret.userId,
          createdAt: ret.createdAt,
          original: ret.fileName,
        });
        try {
          zip.file(
            `files/returns/${file.id}/${ret.id}-${ret.fileName}`,
            await getObject(ret.storageKey),
          );
        } catch {
          manifest[manifest.length - 1].missing = true;
        }
      }
    }
    zip.file("files/manifest.json", JSON.stringify(manifest, null, 2));

    const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    // A 100 MB hard ceiling keeps the response sendable on typical hosts;
    // larger exports split via ?part=files.
    if (bytes.length > 100 * 1024 * 1024)
      return Response.json(
        {
          error:
            "The backup is too large for one download. Download the file-only part with ?part=files and the records part separately.",
        },
        { status: 413 },
      );
    return new Response(bytes as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="practicum-backup-${stamp}${
          filesOnly ? "-files" : ""
        }.zip"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
