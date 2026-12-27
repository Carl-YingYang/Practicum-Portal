import type { Prisma } from "@prisma/client";
import type { PortalData } from "@/domain/portal/snapshot";
import { withoutCredentials } from "@/domain/portal/snapshot";
import { HttpError } from "@/server/security";
import { DEFAULT_EVALUATION_SHEETS } from "@/domain/evaluations/sheets";
/** Aggregate JSON boundary. Prisma on PostgreSQL persists the school state;
 * domain snapshots stay JSON inside the PortalSchool aggregate row. */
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
