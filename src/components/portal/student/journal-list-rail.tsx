"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { JournalStatusBadge } from "@/components/portal/shared/badges";
import { ConfirmDialog } from "@/components/portal/shared/confirm-dialog";
import {
  journalForPeriod,
  type JournalCadence,
} from "@/domain/journal-period";
import { flushChanges } from "@/client/portal-client";
import { useActionRunner } from "@/components/portal/shared/action-feedback";
import { useAppStore } from "@/store/use-app-store";
import { formatDate } from "@/lib/selectors";
import { cn } from "@/lib/utils";
import type { Journal } from "@/lib/types";
import { FilePlus2, Trash2 } from "lucide-react";
export function JournalListRail({
  journals,
  activeId,
  onSelect,
  onNew,
  schoolCadence = "weekly",
  onDeleted,
}: {
  journals: Journal[];
  activeId?: string;
  onSelect: (j: Journal) => void;
  onNew: () => void;
  schoolCadence?: JournalCadence;
  /** Called after a journal was deleted (e.g. to navigate away). */
  onDeleted?: (id: string) => void;
}) {
  const [filter, setFilter] = React.useState("all");
  const [search, setSearch] = React.useState("");
  const [deleteTarget, setDeleteTarget] = React.useState<Journal | null>(null);
  const runAction = useActionRunner();
  // journalsForStudent semantics: the rail only ever receives one student's
  // journals; period overlap marks legacy duplicates (one journal per period
  // is enforced now, so these can only be older records).
  const duplicateIds = new Set<string>();
  for (const j of journals) {
    const others = journals.filter((other) => other.id !== j.id);
    if (
      journalForPeriod(others, j.studentId, j.date, j.cadence ?? schoolCadence)
    )
      duplicateIds.add(j.id);
  }
  const filtered = journals.filter(
    (journal) =>
      (filter === "all" || journal.status === filter) &&
      `${journal.tasks} ${journal.date}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  async function deleteDraft() {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    const ok = await runAction({
      working: "Deleting the draft...",
      success: "Draft deleted.",
      errorHint:
        "The draft was not deleted. Check your connection, then try again.",
      action: async () => {
        useAppStore.getState().deleteJournal(id);
        await flushChanges();
      },
    });
    if (ok) onDeleted?.(id);
    setDeleteTarget(null);
  }
  return (
    <div className="flex h-full flex-col gap-2">
      <Button onClick={onNew} className="h-10 w-full justify-start">
        <FilePlus2 className="h-4 w-4" /> New Journal
      </Button>
      <div className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        My Journals · {journals.length}
      </div>
      <Input
        aria-label="Search my journals"
        placeholder="Search journals…"
        className="min-h-11"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <select
        aria-label="Filter my journals"
        className="min-h-11 rounded-lg border border-input bg-background px-2 text-xs"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      >
        <option value="all">All statuses</option>
        <option value="draft">Draft</option>
        <option value="pending">Submitted</option>
        <option value="approved">Approved</option>
        <option value="rejected">Needs revision</option>
      </select>
      <div className="max-h-[65vh] flex-1 space-y-1.5 overflow-y-auto pr-1 scroll-area-custom">
        {filtered.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
            {journals.length === 0
              ? "No journals yet. Start with New Journal."
              : "No matching journals. Clear your search or change the filter."}
          </p>
        ) : (
          filtered.map((j) => (
            <button
              key={j.id}
              type="button"
              onClick={() => onSelect(j)}
              className={cn(
                "w-full rounded-lg border p-2.5 text-left transition-colors",
                activeId === j.id
                  ? "border-primary bg-primary/5"
                  : "border-border bg-card hover:border-border/80 hover:bg-muted/40",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-foreground">
                  {j.cadence === "twice-weekly"
                    ? "Twice a week entry"
                    : j.cadence === "daily"
                      ? "Daily entry"
                      : "Weekly entry"}
                </span>
                <JournalStatusBadge status={j.status} />
              </div>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {formatDate(j.date)} · {j.hours}h
              </p>
              {duplicateIds.has(j.id) && (
                <p className="mt-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                  Same week as another journal
                </p>
              )}
              <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground/80">
                {j.tasks || "Empty draft"}
              </p>
              <div className="mt-1 flex items-center justify-between gap-1">
                <span className="text-xs font-medium text-primary">
                  {["draft", "rejected"].includes(j.status)
                    ? "Continue editing"
                    : "View journal"}
                </span>
                {["draft", "rejected"].includes(j.status) && (
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label={`Delete draft for ${formatDate(j.date)}`}
                    className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteTarget(j);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.stopPropagation();
                        setDeleteTarget(j);
                      }
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </span>
                )}
              </div>
            </button>
          ))
        )}
      </div>
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete this draft?"
        description={
          deleteTarget
            ? `The draft for ${formatDate(deleteTarget.date)} will be removed. Submitted journals cannot be deleted here.`
            : ""
        }
        confirmLabel="Delete draft"
        destructive
        onConfirm={() => void deleteDraft()}
      />
    </div>
  );
}
