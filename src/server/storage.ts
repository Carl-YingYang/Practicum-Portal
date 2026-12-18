import { studentUploadPolicy } from "./storage/policy";
import type { Prisma } from "@prisma/client";
import { db } from "./database";
import { HttpError } from "./security";
export const REPORT_STORAGE_BYTES = 100 * 1024 * 1024;
export function schoolBudget() {
  const mb = Number(process.env.PORTAL_STORAGE_MB ?? 512);
  return (
    (Number.isFinite(mb) && mb >= 1 && mb <= 102400 ? mb : 512) * 1024 * 1024
  );
}
/** Byte usage is tracked with size metadata columns: the file contents
 * themselves live in the private Supabase Storage bucket, not in PostgreSQL. */
export async function storageUsage(
  schoolId: string,
  tx: Prisma.TransactionClient = db,
) {
  const assets = await tx.reportAsset.aggregate({
    where: { report: { schoolId } },
    _sum: { size: true },
    _count: true,
  });
  const templates = await tx.practicumTemplate.aggregate({
    where: { schoolId },
    _sum: { wordSize: true, exampleSize: true },
  });
  const versions = await tx.practicumTemplateVersion.aggregate({
    where: { template: { schoolId } },
    _sum: { wordSize: true, exampleSize: true },
  });
  const templateBytes =
    (templates._sum.wordSize ?? 0) +
    (templates._sum.exampleSize ?? 0) +
    (versions._sum.wordSize ?? 0) +
    (versions._sum.exampleSize ?? 0);
  const branding = await tx.schoolAsset.aggregate({
    where: { schoolId },
    _sum: { size: true },
  });
  return {
    usedBytes:
      (assets._sum.size ?? 0) + templateBytes + (branding._sum.size ?? 0),
    reportBytes: assets._sum.size ?? 0,
    templateBytes,
    files: assets._count,
    limitBytes: schoolBudget(),
    studentUploads: studentUploadPolicy(),
    reportLimitBytes: REPORT_STORAGE_BYTES,
  };
}
/** Acquire the same school write lock as portal commands before counting.
 * Existing files remain readable even when a smaller budget is configured. */
export async function reserveStorage(
  tx: Prisma.TransactionClient,
  schoolId: string,
  growth: number,
) {
  await tx.portalSchool.update({
    where: { id: schoolId },
    data: { revision: { increment: 0 } },
  });
  const usage = await storageUsage(schoolId, tx);
  if (growth > 0 && usage.usedBytes + growth > usage.limitBytes)
    throw new HttpError(
      413,
      "School file storage is full. Remove unused evidence or old generated bundles in the report export history, then retry. Existing records are retained.",
    );
}
