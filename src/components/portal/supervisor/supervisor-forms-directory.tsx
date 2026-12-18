"use client";
import * as React from "react";
import { useAppStore } from "@/store/use-app-store";
import { PageHeader } from "@/components/portal/layout/page-header";
import { Badge } from "@/components/portal/shared/badges";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { assignmentAppliesTo } from "@/lib/selectors";
import type { FormCategory } from "@/lib/types";
import { Search, ClipboardCheck, Users, Eye } from "lucide-react";

const DIRECTORY_FILTERS: { key: string; label: string }[] = [
  { key: "all", label: "All Forms" },
  { key: "evaluation", label: "Evaluation Forms" },
  { key: "practicum", label: "Practicum Forms" },
  { key: "journal", label: "Journal Forms" },
  { key: "other", label: "Other Published Forms" },
];

function matchesFilter(
  filter: string,
  category: FormCategory | string,
): boolean {
  const value = category.toLowerCase();
  if (filter === "all") return true;
  if (filter === "evaluation")
    return value.includes("evaluation") || value.includes("ojt");
  if (filter === "practicum")
    return value.includes("practicum") || value.includes("requirement");
  if (filter === "journal") return value.includes("journal");
  return !(
    value.includes("evaluation") ||
    value.includes("ojt") ||
    value.includes("practicum") ||
    value.includes("requirement") ||
    value.includes("journal")
  );
}

/** Catalog of published forms the supervisor can access. Distinct from
 * Assigned Forms: this answers "which forms exist and who completes them",
 * while Assigned Forms holds the supervisor's actual work. */
export function SupervisorFormsDirectory() {
  const forms = useAppStore((s) => s.formDocuments);
  const assignments = useAppStore((s) => s.formAssignments);
  const currentUser = useAppStore((s) => s.currentUser);
  const navigate = useAppStore((s) => s.navigate);
  const [filter, setFilter] = React.useState("all");
  const [search, setSearch] = React.useState("");

  const published = forms.filter(
    (form) => form.status === "published" && !form.trashedAt,
  );
  const visible = published.filter(
    (form) =>
      matchesFilter(filter, form.category) &&
      (!search.trim() ||
        `${form.title} ${form.description}`
          .toLowerCase()
          .includes(search.trim().toLowerCase())),
  );

  return (
    <div>
      <PageHeader
        title="Forms Directory"
        description="Every published form in the program, and who completes it. Your own assigned work lives under Assigned Forms."
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {DIRECTORY_FILTERS.map((option) => (
          <button
            key={option.key}
            type="button"
            onClick={() => setFilter(option.key)}
            aria-pressed={filter === option.key}
            className={
              filter === option.key
                ? "rounded-full bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground"
                : "rounded-full border border-border px-4 py-1.5 text-sm text-muted-foreground hover:bg-muted"
            }
          >
            {option.label}
          </button>
        ))}
        <div className="relative ml-auto w-full max-w-xs">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search forms"
            aria-label="Search forms"
            className="pl-9"
          />
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {visible.map((form) => {
          const supervisorAssignment = assignments.find(
            (assignment) =>
              assignment.formId === form.id &&
              !assignment.retired &&
              assignmentAppliesTo(assignment, currentUser!),
          );
          const studentsComplete =
            !supervisorAssignment &&
            assignments.some(
              (assignment) =>
                assignment.formId === form.id && !assignment.retired,
            );
          return (
            <article
              key={form.id}
              className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-base font-semibold leading-snug">
                  {form.title}
                </h2>
                <Badge tone="slate">v{form.version}</Badge>
              </div>
              {form.description && (
                <p className="mt-1 line-clamp-3 text-sm text-muted-foreground">
                  {form.description}
                </p>
              )}
              <p className="mt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {form.category}
              </p>
              <div className="mt-3 flex items-center gap-2 text-sm">
                {form.referenceOnly ? (
                  <>
                    <Eye className="size-4 text-muted-foreground" />
                    <span className="text-muted-foreground">
                      Reference only — no one needs to answer this
                    </span>
                  </>
                ) : supervisorAssignment ? (
                  <>
                    <ClipboardCheck className="size-4 text-primary" />
                    <span className="font-medium">You complete this form</span>
                  </>
                ) : studentsComplete ? (
                  <>
                    <Users className="size-4 text-muted-foreground" />
                    <span className="text-muted-foreground">
                      Students complete this form
                    </span>
                  </>
                ) : (
                  <span className="text-muted-foreground">
                    Not currently assigned
                  </span>
                )}
              </div>
              <div className="mt-4 flex-1" />
              {supervisorAssignment && !form.referenceOnly && (
                <Button
                  className="w-full"
                  onClick={() =>
                    navigate("supervisor.form-view", {
                      formId: form.id,
                      assignmentId: supervisorAssignment.id,
                    })
                  }
                >
                  {supervisorAssignment.dueDate ? "Fill out form" : "Fill out form"}
                </Button>
              )}
            </article>
          );
        })}
        {!visible.length && (
          <p className="col-span-full rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            No published forms match this filter yet.
          </p>
        )}
      </div>
    </div>
  );
}
