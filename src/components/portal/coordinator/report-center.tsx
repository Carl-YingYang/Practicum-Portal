"use client";
import * as React from "react";
import dynamic from "next/dynamic";
import { useAppStore } from "@/store/use-app-store";
import type { ViewParams } from "@/lib/types";
import { WorkspaceLoader } from "@/components/portal/shared/workspace-loader";
import { PageHeader } from "@/components/portal/layout/page-header";
import { SectionCard } from "@/components/portal/shared/section-card";
import { Badge } from "@/components/portal/shared/badges";
import { ProgressRing } from "@/components/portal/shared/progress-ring";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { pendingSubmissionsForCoordinator } from "@/lib/selectors";
import { cn } from "@/lib/utils";
import { FileText, ClipboardCheck, Send, LayoutDashboard } from "lucide-react";

const FormsHub = dynamic(
  () => import("./forms-hub").then((module) => module.FormsHub),
  { loading: () => <WorkspaceLoader /> },
);
const ReportFormatScreen = dynamic(
  () =>
    import("./report-format-screen").then(
      (module) => module.ReportFormatScreen,
    ),
  { loading: () => <WorkspaceLoader /> },
);
const CoordinatorReports = dynamic(
  () =>
    import("./coordinator-reports").then(
      (module) => module.CoordinatorReports,
    ),
  { loading: () => <WorkspaceLoader /> },
);

type CenterTab =
  | "overview"
  | "forms"
  | "submissions"
  | "assignments"
  | "format"
  | "exports";

const TABS: { key: CenterTab; label: string; icon: React.ReactNode }[] = [
  { key: "overview", label: "Overview", icon: <LayoutDashboard className="size-4" /> },
  { key: "forms", label: "Form Library", icon: <FileText className="size-4" /> },
  { key: "submissions", label: "Submissions & Reviews", icon: <ClipboardCheck className="size-4" /> },
  { key: "assignments", label: "Assignments", icon: <Send className="size-4" /> },
  { key: "format", label: "Report Format", icon: <FileText className="size-4" /> },
  { key: "exports", label: "Exports", icon: <FileText className="size-4" /> },
];

function StatTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | number;
  tone?: "default" | "warning" | "positive";
}) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 text-2xl font-semibold tabular-nums",
          tone === "warning" && "text-amber-600 dark:text-amber-400",
          tone === "positive" && "text-emerald-600 dark:text-emerald-400",
        )}
      >
        {value}
      </p>
    </div>
  );
}

function OverviewPanel() {
  const students = useAppStore((s) => s.students);
  const supervisors = useAppStore((s) => s.supervisors);
  const companies = useAppStore((s) => s.companies);
  const journals = useAppStore((s) => s.journals);
  const evaluations = useAppStore((s) => s.evaluations);
  const formDocuments = useAppStore((s) => s.formDocuments);
  const formAssignments = useAppStore((s) => s.formAssignments);
  const formSubmissions = useAppStore((s) => s.formSubmissions);
  const placementGroups = useAppStore((s) => s.placementGroups);
  const navigate = useAppStore((s) => s.navigate);

  const [programFilter, setProgramFilter] = React.useState("all");
  const [supervisorFilter, setSupervisorFilter] = React.useState("all");
  const [companyFilter, setCompanyFilter] = React.useState("all");

  const active = students.filter((s) => s.status === "active");
  const filtered = active.filter(
    (s) =>
      (programFilter === "all" || (s.course ?? "") === programFilter) &&
      (supervisorFilter === "all" || s.supervisorId === supervisorFilter) &&
      (companyFilter === "all" || s.companyId === companyFilter),
  );
  const totalRequired = filtered.reduce((sum, s) => sum + (s.requiredHours || 0), 0);
  const totalCompleted = filtered.reduce((sum, s) => sum + (s.loggedHours || 0), 0);
  const pct = (s: { loggedHours?: number; requiredHours?: number }) =>
    s.requiredHours ? Math.min(100, Math.round(((s.loggedHours ?? 0) / s.requiredHours) * 100)) : 0;
  const nearing = filtered.filter((s) => pct(s) >= 90 && pct(s) < 100);
  const behind = filtered.filter((s) => pct(s) < 50);
  const unassigned = active.filter((s) => !s.supervisorId);
  const assignedFormIds = new Set(formAssignments.map((a) => a.formId));
  const publishedForms = formDocuments.filter(
    (f) => f.status === "published" && !f.trashedAt,
  );
  const submissionsByAssignment = new Set(
    formSubmissions.map((s) => s.assignmentId).filter(Boolean),
  );
  const awaitingResponse = formAssignments.filter(
    (a) => !submissionsByAssignment.has(a.id),
  ).length;
  const pendingReviews = pendingSubmissionsForCoordinator(formSubmissions).length;
  const approved = formSubmissions.filter((s) => s.status === "approved").length;
  const pendingJournals = journals.filter((j) => j.status === "pending").length;
  const submittedEvaluations = evaluations.filter(
    (e) => e.status === "submitted",
  ).length;

  const programs = [...new Set(active.map((s) => s.course ?? "").filter(Boolean))].sort();

  return (
    <div className="space-y-4">
      <SectionCard
        title="Operational overview"
        description="Counts come from saved portal records for the current filters."
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile label="Active students" value={filtered.length} />
          <StatTile label="Active supervisors" value={supervisors.filter((s) => s.status === "active").length} />
          <StatTile label="Placement groups" value={placementGroups.length} />
          <StatTile
            label="Students without a supervisor"
            value={unassigned.length}
            tone={unassigned.length ? "warning" : "default"}
          />
          <StatTile label="Required hours (total)" value={totalRequired.toLocaleString()} />
          <StatTile
            label="Completed hours (total)"
            value={Math.round(totalCompleted).toLocaleString()}
            tone="positive"
          />
          <StatTile label="Nearing completion (≥90%)" value={nearing.length} />
          <StatTile
            label="Behind (below 50%)"
            value={behind.length}
            tone={behind.length ? "warning" : "default"}
          />
          <StatTile label="Journals awaiting review" value={pendingJournals} tone={pendingJournals ? "warning" : "default"} />
          <StatTile label="Submitted evaluations" value={submittedEvaluations} />
          <StatTile label="Forms awaiting response" value={awaitingResponse} tone={awaitingResponse ? "warning" : "default"} />
          <StatTile label="Submissions awaiting review" value={pendingReviews} tone={pendingReviews ? "warning" : "default"} />
          <StatTile label="Published forms" value={publishedForms.length} />
          <StatTile label="Approved submissions" value={approved} tone="positive" />
        </div>
      </SectionCard>

      <SectionCard
        title="Student progress"
        description="Filter by program, supervisor or company; open a student for the full record."
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Program</p>
            <Select value={programFilter} onValueChange={setProgramFilter}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="All programs" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All programs</SelectItem>
                {programs.map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Supervisor</p>
            <Select value={supervisorFilter} onValueChange={setSupervisorFilter}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="All supervisors" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All supervisors</SelectItem>
                {supervisors.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Company</p>
            <Select value={companyFilter} onValueChange={setCompanyFilter}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="All companies" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All companies</SelectItem>
                {companies.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="mt-4 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Program</TableHead>
                <TableHead>Supervisor</TableHead>
                <TableHead className="text-right">Hours</TableHead>
                <TableHead className="w-28">Progress</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((s) => {
                const percent = pct(s);
                const supervisor = supervisors.find((x) => x.id === s.supervisorId);
                return (
                  <TableRow
                    key={s.id}
                    className="cursor-pointer"
                    onClick={() => navigate("coordinator.student-view", { studentId: s.id })}
                  >
                    <TableCell className="font-medium">{s.name}</TableCell>
                    <TableCell className="text-muted-foreground">{s.course || "—"}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {supervisor?.name ?? (
                        <Badge tone="amber">Unassigned</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {Math.round(s.loggedHours ?? 0)} / {s.requiredHours}
                    </TableCell>
                    <TableCell>
                      <ProgressRing value={percent} size={40} />
                    </TableCell>
                    <TableCell>
                      {percent >= 100 ? (
                        <Badge tone="emerald">Completed</Badge>
                      ) : percent >= 90 ? (
                        <Badge tone="teal">Nearing completion</Badge>
                      ) : percent < 50 ? (
                        <Badge tone="amber">Behind</Badge>
                      ) : (
                        <Badge tone="slate">On track</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
              {!filtered.length && (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-sm text-muted-foreground">
                    No active students match these filters.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </SectionCard>
    </div>
  );
}

/** The Coordinator Report Center: one workspace for overview, forms,
 * submissions and reviews, assignments, report format and exports. */
export function ReportCenter() {
  const viewParams = useAppStore((s) => s.viewParams) as ViewParams;
  const navigate = useAppStore((s) => s.navigate);
  const tab = (viewParams.tab as CenterTab | undefined) ?? "overview";

  function switchTab(next: CenterTab) {
    navigate("coordinator.reports", { tab: next });
  }

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Manage forms, assignments, reviews, the report format and exports from one place."
      />
      <div
        role="tablist"
        aria-label="Report center sections"
        className="mb-4 flex flex-wrap gap-2 border-b border-border pb-3"
      >
        {TABS.map((item) => (
          <button
            key={item.key}
            role="tab"
            aria-selected={tab === item.key}
            onClick={() => switchTab(item.key)}
            className={cn(
              "inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors",
              tab === item.key
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>
      {tab === "overview" && <OverviewPanel />}
      {(tab === "forms" || tab === "submissions" || tab === "assignments") && (
        <FormsHub
          key={`${tab}:${(viewParams as { formId?: string }).formId ?? "all"}`}
        />
      )}
      {tab === "format" && <ReportFormatScreen />}
      {tab === "exports" && <CoordinatorReports />}
    </div>
  );
}
