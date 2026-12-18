import { reportSources } from "./sources";
import type { ReportContent, ReportAssetInfo } from "./model";
import type { PortalData } from "@/domain/portal/snapshot";
import { accountUsers } from "@/lib/prototype";
import { journalPeriod } from "@/domain/journal-period";
import { totalMinutes } from "@/domain/attendance/hours";

export { formatHM } from "@/domain/attendance/hours";
export function reportChecks(
  content: ReportContent,
  data: PortalData,
  assets: Pick<ReportAssetInfo, "kind" | "sectionId" | "mime">[],
  binding?: import("@/domain/templates/model").TemplateBinding,
) {
  data = reportSources(content, data, binding);
  const issues: string[] = [];
  for (const s of content.sections.filter((s) => s.included)) {
    const prefix = s.studentId
      ? `${data.students.find((st) => st.id === s.studentId)?.name ?? "Student"} — `
      : "";
    if (s.kind === "narrative" && !s.body.trim())
      issues.push(`${prefix}${s.title}: add content.`);
    if (
      s.kind === "evidence" &&
      !s.body.trim() &&
      !assets.some((a) => a.kind === "evidence" && a.sectionId === s.id)
    )
      issues.push(`${prefix}${s.title}: describe the image placeholder.`);
    if (s.status !== "reviewed")
      issues.push(
        `${prefix}${s.title}: ${s.status === "ready" ? "awaiting review" : "not reviewed"}.`,
      );
    if (s.kind === "journals") {
      const journals = data.journals.filter((j) => j.studentId === s.studentId);
      if (!journals.length)
        issues.push(`${prefix}${s.title}: no journal entries.`);
      const periods = new Set<string>();
      for (const j of journals) {
        const p = journalPeriod(j.date, j.cadence ?? "weekly");
        const key = p.start + "/" + p.end;
        if (periods.has(key))
          issues.push(`${prefix}Duplicate journal period ${key}.`);
        periods.add(key);
      }
      if (journals.some((j) => j.status !== "approved"))
        issues.push(`${prefix}Some journals are drafts or awaiting approval.`);
    }
    if (s.kind === "forms") {
      const scoped = reportSources(content, data, binding, s.template);
      const user = accountUsers(data).find((u) => u.studentId === s.studentId);
      for (const fid of binding?.sections.find((d) => d.key === s.template)
        ?.formIds ?? []) {
        const title =
          data.formDocuments.find((f) => f.id === fid)?.title ?? "Assigned form";
        const related = scoped.formSubmissions.filter(
          (f) =>
            f.formId === fid &&
            (f.targetStudentId === s.studentId || f.userId === user?.id),
        );
        if (!related.some((f) => f.status === "approved")) {
          if (related.some((f) => f.status === "submitted" || f.status === "under_review"))
            issues.push(
              `${prefix}${s.title}: ${title} has a submitted response awaiting review.`,
            );
          else
            issues.push(
              `${prefix}${s.title}: ${title} needs an approved response.`,
            );
        }
      }
      if (
        !scoped.formSubmissions.some(
          (f) =>
            f.status === "approved" &&
            (f.targetStudentId === s.studentId || f.userId === user?.id),
        ) &&
        !scoped.evaluations.some(
          (e) => e.studentId === s.studentId && e.status === "submitted",
        )
      )
        issues.push(
          `${prefix}${s.title}: no approved form response or submitted evaluation.`,
        );
    }
    if (
      s.kind === "attendance" &&
      data.timeLogs.some((t) => t.userId === s.studentId && !t.clockOutAt)
    )
      issues.push(
        `${prefix}Running attendance is excluded from completed hours.`,
      );
  }
  for (const s of content.sections.filter((s) => s.required && !s.included))
    issues.push(`${s.title}: required section excluded.`);

  return [...new Set(issues)];
}
/** Exact completed minutes; overlapping intervals count once. The one source
 * of truth is domain/attendance/hours.ts. */
export function attendanceMinutes(
  data: PortalData,
  studentId: string,
  endMs = Infinity,
) {
  return totalMinutes(
    data.timeLogs.filter(
      (t) => t.role === "student" && t.userId === studentId,
    ),
    { until: endMs },
  );
}
export function durationLabel(minutes: number) {
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
