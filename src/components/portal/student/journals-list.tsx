"use client";
import * as React from "react";
import { PageHeader } from "@/components/portal/layout/page-header";
import { JournalHoursSummary } from "./journal-hours-summary";
import { journalForPeriod, journalPeriodLabel } from "@/domain/journal-period";
import { SectionCard } from "@/components/portal/shared/section-card";
import { DataTable, type Column } from "@/components/portal/shared/data-table";
import { EmptyState } from "@/components/portal/shared/empty-state";
import { JournalStatusBadge } from "@/components/portal/shared/badges";
import { useAppStore } from "@/store/use-app-store";
import {
  formatDate,
  getStudent,
  journalsForStudent,
  weekLabel,
} from "@/lib/selectors";
import type { Journal, JournalStatus } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ChevronRight, NotebookText, Plus } from "lucide-react";
type FilterKey = "all" | JournalStatus;
const filterChips: {
  key: FilterKey;
  label: string;
}[] = [
  { key: "all", label: "All" },
  { key: "draft", label: "Draft" },
  { key: "pending", label: "Submitted" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Needs revision" },
];
export function JournalsList() {
  const currentUser = useAppStore((s) => s.currentUser);
  const students = useAppStore((s) => s.students);
  const journals = useAppStore((s) => s.journals);
  const navigate = useAppStore((s) => s.navigate);
  const [filter, setFilter] = React.useState<FilterKey>("all");
  const student = getStudent(students, currentUser?.studentId);
  if (!student) {
    return (
      <EmptyState
        icon={NotebookText}
        title="Student record not found"
        description="We couldn't load your student profile."
      />
    );
  }
  const allJournals = journalsForStudent(journals, student.id);
  // Legacy duplicates: two entries covering the same period. One journal per
  // period is enforced now, so these can only be older records — label them
  // so the student knows which extra draft to delete.
  const duplicateIds = new Set(
    allJournals
      .filter(
        (j) =>
          journalForPeriod(
            allJournals.filter((other) => other.id !== j.id),
            j.studentId,
            j.date,
            j.cadence ?? "weekly",
          ),
      )
      .map((j) => j.id),
  );
  const openJournal = (journal: Journal) =>
    navigate(
      ["draft", "rejected"].includes(journal.status)
        ? "student.journal-new"
        : "student.journal-view",
      { journalId: journal.id },
    );
  const filtered =
    filter === "all"
      ? allJournals
      : allJournals.filter((j) => j.status === filter);
  const counts: Record<FilterKey, number> = {
    all: allJournals.length,
    draft: allJournals.filter((j) => j.status === "draft").length,
    pending: allJournals.filter((j) => j.status === "pending").length,
    approved: allJournals.filter((j) => j.status === "approved").length,
    rejected: allJournals.filter((j) => j.status === "rejected").length,
  };
  const columns: Column<Journal>[] = [
    {
      key: "date",
      header: "Date",
      cell: (j) => <span className="font-medium">{formatDate(j.date)}</span>,
      sortValue: (j) => j.date,
    },
    {
      key: "week",
      header: "Period",
      cell: (j) => (
        <span className="text-muted-foreground">{journalPeriodLabel(j)}</span>
      ),
      sortValue: (j) => j.date,
      hideOnMobile: true,
    },
    {
      key: "hours",
      header: "Hours",
      cell: (j) => `${j.hours}h`,
      align: "right",
      sortValue: (j) => j.hours,
    },
    {
      key: "status",
      header: "Status",
      cell: (j) => (
        <span className="inline-flex flex-col items-start gap-1">
          <JournalStatusBadge status={j.status} />
          {duplicateIds.has(j.id) && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
              Same week as another journal
            </span>
          )}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (j) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            openJournal(j);
          }}
        >
          {["draft", "rejected"].includes(j.status)
            ? "Continue editing"
            : "View"}{" "}
          <ChevronRight className="h-4 w-4" />
        </Button>
      ),
    },
  ];
  return (
    <>
      <PageHeader
        breadcrumb="Journals"
        description="Track and submit your practicum journals."
        actions={
          <Button onClick={() => navigate("student.journal-new")}>
            <Plus className="h-4 w-4" /> New Journal
          </Button>
        }
      />

      <JournalHoursSummary />
      <SectionCard noPadding>
        {/* Filter chips */}
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3">
          {filterChips.map((chip) => {
            const active = filter === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => setFilter(chip.key)}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground shadow-sm"
                    : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
                aria-pressed={active}
              >
                {chip.label}
                <span
                  className={cn(
                    "rounded-full px-1.5 text-xs tabular-nums",
                    active
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {counts[chip.key]}
                </span>
              </button>
            );
          })}
        </div>

        <DataTable
          columns={columns}
          rows={filtered}
          getRowId={(j) => j.id}
          defaultSortKey="date"
          defaultSortDir="desc"
          rowAccent={(j) => (j.status === "rejected" ? "amber" : undefined)}
          onRowClick={openJournal}
          mobileCard={(j) => (
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    {formatDate(j.date)}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {journalPeriodLabel(j)}
                  </p>
                  {duplicateIds.has(j.id) && (
                    <p className="mt-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                      Same week as another journal
                    </p>
                  )}
                </div>
                <JournalStatusBadge status={j.status} />
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2">
                <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Hours
                </span>
                <span className="font-mono text-sm font-bold tabular-nums text-foreground">
                  {j.hours}h
                </span>
              </div>
              <div className="flex items-center justify-end pt-1 text-xs font-medium text-primary">
                {["draft", "rejected"].includes(j.status)
                  ? "Continue editing"
                  : "View"}
                <ChevronRight className="h-3.5 w-3.5" />
              </div>
            </div>
          )}
          emptyState={
            <div className="p-5">
              {allJournals.length === 0 ? (
                <EmptyState
                  icon={NotebookText}
                  title="No journals yet"
                  description="Write your first journal using your completed attendance hours."
                  actionLabel="New Journal"
                  onAction={() => navigate("student.journal-new")}
                />
              ) : (
                <EmptyState
                  icon={NotebookText}
                  title={`No ${filter === "all" ? "" : filter + " "}journals`}
                  description="Try a different filter to see your journals."
                />
              )}
            </div>
          }
        />
      </SectionCard>
    </>
  );
}
export default JournalsList;
