/**
 * Restore the sample forms to every school workspace. IDEMPOTENT:
 * - Only ADDS records whose id is missing from that school's saved state.
 * - Never edits or deletes existing records.
 * - Safe to run repeatedly (second run is a no-op).
 *
 * Forms and their default assignments are restored; user answers
 * (formSubmissions) are never touched.
 */
const path = require("node:path");
process.chdir(path.join(__dirname, ".."));
const { load } = require("../tests/load-ts.cjs");
const { PrismaClient } = require("@prisma/client");

async function main() {
  const { formDocuments, formAssignments } = load("src/lib/mock-data.ts");
  const db = new PrismaClient();
  try {
    const schools = await db.portalSchool.findMany({
      select: { id: true, name: true, stateJson: true },
    });
    let added = 0;
    for (const school of schools) {
      const data = JSON.parse(school.stateJson);
      data.formDocuments = Array.isArray(data.formDocuments)
        ? data.formDocuments
        : [];
      data.formAssignments = Array.isArray(data.formAssignments)
        ? data.formAssignments
        : [];
      data.formSubmissions = Array.isArray(data.formSubmissions)
        ? data.formSubmissions
        : [];
      const formIds = new Set(data.formDocuments.map((f) => f.id));
      const assignmentKeys = new Set(
        data.formAssignments.map((a) => `${a.id}:${a.formId}`),
      );
      const newForms = formDocuments.filter((f) => !formIds.has(f.id));
      // Only keep assignments for forms that exist here (restored or already present).
      const keptAssignments = formAssignments.filter(
        (a) =>
          !assignmentKeys.has(`${a.id}:${a.formId}`) &&
          (formIds.has(a.formId) || newForms.some((nf) => nf.id === a.formId)),
      );
      if (newForms.length === 0 && keptAssignments.length === 0) continue;
      data.formDocuments.push(...newForms);
      data.formAssignments.push(...keptAssignments);
      await db.portalSchool.update({
        where: { id: school.id },
        data: { stateJson: JSON.stringify(data) },
      });
      added += newForms.length;
      console.log(
        `school ${school.id} (${school.name}): +${newForms.length} forms, +${keptAssignments.length} assignments`,
      );
    }
    console.log(`DONE — ${added} sample form(s) restored.`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
