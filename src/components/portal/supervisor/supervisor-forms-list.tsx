"use client";
import { useState } from "react";
import { useAppStore } from "@/store/use-app-store";
import { assignedFormsForUser, submissionFor } from "@/lib/selectors";
import { PageHeader } from "../layout/page-header";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { SubmissionStatusBadge } from "../shared/badges";
import { SectionCard } from "../shared/section-card";
import { EmptyState } from "../shared/empty-state";
import { FileDown, FileText } from "lucide-react";

/** One Forms page for supervisors. Every assigned form shows how many of
 * the assigned students are done ("1 of 3 students done") with a row per
 * student. Nothing is ever marked complete or approved automatically — only
 * real submitted responses count. */
export function SupervisorFormsList() {
  const state = useAppStore();
  const nav = useAppStore((s) => s.navigate);
  const [search, setSearch] = useState("");
  if (!state.currentUser) return null;
  const cards = assignedFormsForUser(
    state.formDocuments,
    state.formAssignments,
    state.currentUser,
  ).map(({ form, assignment }) => {
    // Per-student targets: evaluation/ojt forms are filled once per intern;
    // other forms are a single response for the supervisor.
    const targets = ["evaluation", "ojt"].includes(form.category)
      ? state.students
          .filter(
            (s) =>
              s.supervisorId === state.currentUser!.supervisorId &&
              s.status === "active",
          )
          .map((s) => s.id)
      : [undefined];
    const rows = targets.map((targetId) => {
      const sub = submissionFor(
        state.formSubmissions,
        form.id,
        state.currentUser!.id,
        targetId,
      );
      return {
        targetId,
        student: state.students.find((s) => s.id === targetId),
        status: sub?.status ?? ("not_started" as const),
        submissionId: sub?.id,
      };
    });
    const done = rows.filter(
      (r) =>
        r.status === "submitted" ||
        r.status === "under_review" ||
        r.status === "approved",
    ).length;
    return { form, assignment, rows, done };
  });
  const visible = cards.filter(
    ({ form }) =>
      !form.trashedAt &&
      (!search ||
        form.title.toLowerCase().includes(search.toLowerCase())),
  );
  // Evaluation/OJT forms are filled once per intern; every other form is a
  // single response from the supervisor themselves.
  const isPerIntern = (category: string) =>
    ["evaluation", "ojt"].includes(category);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 px-4 pb-24 pt-4 @container">
      <PageHeader
        title="Forms"
        breadcrumb="Dashboard"
        description="Forms assigned to you. Open one to fill or review it."
      />
      <div className="relative">
        <FileText className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search assigned forms..."
          className="h-10 pl-9"
        />
      </div>
      {visible.length === 0 ? (
        <SectionCard>
          <EmptyState
            icon={FileText}
            title="No forms assigned yet"
            description="When the coordinator sends a form to supervisors, it appears here."
            tone="slate"
          />
        </SectionCard>
      ) : (
        visible.map(({ form, rows, done }) => {
          const perIntern = isPerIntern(form.category);
          const single = rows.length === 1;
          return (
          <SectionCard
            key={form.id}
            title={form.title}
            description={
              perIntern
                ? single
                  ? "One row — your intern."
                  : "One row per intern. Complete every row."
                : "One response — yours."
            }
          >
            {/* A single self-response has no cohort to track — the
                "0 of 1 students done" line would only confuse. */}
            {(perIntern || !single) && (
              <p className="mb-3 text-sm font-medium">
                {done} of {rows.length}{" "}
                {rows.length === 1 ? "student" : "students"} done
              </p>
            )}
            <ul className="space-y-2">
              {rows.map((row) => (
                <li
                  key={row.targetId ?? "self"}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-card px-3 py-2"
                >
                  <span className="min-w-0 truncate text-sm font-medium">
                    {row.student?.name ?? "My response"}
                  </span>
                  <span className="flex items-center gap-2">
                    <SubmissionStatusBadge status={row.status} />
                    <Button
                      size="sm"
                      variant={row.status === "not_started" ? "default" : "outline"}
                      onClick={() =>
                        nav("supervisor.form-view", {
                          formId: form.id,
                          studentId: row.targetId,
                        })
                      }
                    >
                      {row.status === "not_started" ? "Fill in" : "Open"}
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-3">
              <Button asChild variant="outline" size="sm">
                <a href={`/api/forms/${form.id}/export?mode=blank`}>
                  <FileDown className="size-4" />
                  Download Word
                </a>
              </Button>
            </div>
          </SectionCard>
          );
        })
      )}
    </div>
  );
}
