import type { Prisma } from "@prisma/client";
import type { PortalData } from "@/domain/portal/snapshot";
import { withoutCredentials } from "@/domain/portal/snapshot";
import { HttpError } from "@/server/security";
import { DEFAULT_EVALUATION_SHEETS } from "@/domain/evaluations/sheets";
/** Aggregate JSON boundary. Prisma on PostgreSQL persists the school state;
 * domain snapshots stay JSON inside the PortalSchool aggregate row. */

/** Remove rows whose `id` was already seen, keeping the FIRST occurrence.
 * A saved state that somehow carries the same record twice (an older import
 * path or a manual merge) made React render lists with duplicate keys —
 * e.g. two children with the key `form-1` in the coordinator's Forms hub —
 * and twice-counted rows. Deduping at the aggregate boundary fixes every
 * list at once and never touches the stored JSON. */
function dedupeById<T extends { id?: unknown }>(rows: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of rows ?? []) {
    const id = typeof row?.id === "string" ? row.id : undefined;
    if (id === undefined) {
      out.push(row);
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(row);
  }
  return out;
}

const DEDUPED_COLLECTIONS = [
  "students",
  "supervisors",
  "coordinators",
  "companies",
  "journals",
  "timeLogs",
  "evaluations",
  "evaluationSheets",
  "activity",
  "formDocuments",
  "formAssignments",
  "formSubmissions",
  "placementGroups",
  "sharedProjects",
] as const;

export function decodeSchoolState(stateJson: string): PortalData {
  try {
    const data = JSON.parse(stateJson);
    if (!data || !Array.isArray(data.students)) throw Error();
    // Collections added after the first deployment default to empty so older
    // saved states keep loading without a data migration.
    for (const key of ["placementGroups", "sharedProjects"] as const)
      if (!Array.isArray(data[key])) data[key] = [];
    // Billing left the MVP; ignore legacy saved keys instead of erroring.
    delete data.subscription;
    delete data.toolsConfig;
    // The report builder and practicum templates are gone; their saved keys
    // are ignored. FORM data is never dropped: existing schools keep their
    // formDocuments / formAssignments / formSubmissions, and older states
    // without those keys load with empty collections.
    delete data.reportFormat;
    for (const key of ["formDocuments", "formAssignments", "formSubmissions"] as const)
      if (!Array.isArray(data[key])) data[key] = [];
    if (!Array.isArray(data.evaluationSheets) || !data.evaluationSheets.length)
      data.evaluationSheets = DEFAULT_EVALUATION_SHEETS;
    for (const key of DEDUPED_COLLECTIONS)
      if (Array.isArray(data[key])) data[key] = dedupeById(data[key]);
    return data;
  } catch {
    throw new HttpError(
      503,
      "Saved school records could not be read. Restore a database backup; do not reset user records.",
    );
  }
}
export async function writeSchoolState(
  tx: Prisma.TransactionClient,
  schoolId: string,
  expectedRevision: number,
  data: PortalData,
) {
  const result = await tx.portalSchool.updateMany({
    where: { id: schoolId, revision: expectedRevision },
    data: {
      name: data.schoolIdentity.name,
      stateJson: JSON.stringify(withoutCredentials(data)),
    },
  });
  if (!result.count)
    throw new HttpError(409, "School records changed. Reload before retrying.");
}
