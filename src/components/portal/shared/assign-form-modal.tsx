"use client";

import { flushChanges } from "@/client/portal-client";
import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { ConfirmDialog } from "./confirm-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  CalendarClock,
  Users,
  GraduationCap,
  CheckCircle2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/use-app-store";
import { useToast } from "@/hooks/use-toast";
import {
  type FormDocument,
  type FormSubmission,
  type User,
  FORM_CATEGORY_LABELS,
} from "@/lib/types";
import { assignmentAppliesTo } from "@/lib/selectors";
import { useAccountUsers } from "@/lib/use-account-users";

type GroupChoice = "none" | "all" | "selected";

const choiceOptions: {
  value: GroupChoice;
  label: string;
  description: string;
}[] = [
  { value: "none", label: "None", description: "No one in this group." },
  { value: "all", label: "Everyone", description: "Every active member." },
  {
    value: "selected",
    label: "Selected people",
    description: "Pick exactly who responds.",
  },
];

/**
 * AssignFormModal — shows and sets a published form's audience in one
 * place. Students and supervisors can each be "none / everyone / selected",
 * both together. Save makes the audience exactly what is shown: adding,
 * trimming and removing in one step. Removing everyone unassigns the form;
 * answers are never deleted.
 */
export function AssignFormModal({
  open,
  onOpenChange,
  form,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  form: FormDocument | null;
}) {
  const { toast } = useToast();
  const allUsers = useAccountUsers();
  const users = React.useMemo(
    () =>
      allUsers.filter(
        (u) => u.role !== "coordinator" && u.accountStatus !== "disabled",
      ),
    [allUsers],
  );
  const formAssignments = useAppStore((s) => s.formAssignments);
  const formSubmissions = useAppStore((s) => s.formSubmissions);
  const setFormAudience = useAppStore((s) => s.setFormAudience);

  const [studentChoice, setStudentChoice] =
    React.useState<GroupChoice>("none");
  const [supervisorChoice, setSupervisorChoice] =
    React.useState<GroupChoice>("none");
  const [studentIds, setStudentIds] = React.useState<string[]>([]);
  const [supervisorIds, setSupervisorIds] = React.useState<string[]>([]);
  const [dueDate, setDueDate] = React.useState<string>("");
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState("");
  const [confirmRemoval, setConfirmRemoval] = React.useState<{
    removed: User[];
    unfinished: number;
    input: Parameters<typeof setFormAudience>[0];
    finalLabel: string;
  } | null>(null);

  const studentUsers = React.useMemo(
    () => users.filter((u) => u.role === "student"),
    [users],
  );
  const supervisorUsers = React.useMemo(
    () => users.filter((u) => u.role === "supervisor"),
    [users],
  );

  // Preselect exactly who is assigned right now (plain assignments only —
  // report requirements are managed in the report flow). Overlapping rows
  // merge into one picture.
  React.useEffect(() => {
    if (!open || !form) return;
    const plain = formAssignments.filter(
      (a) => a.formId === form.id && !a.reportId && !a.retired,
    );
    const specificIds = plain
      .filter((a) => a.target === "specific_users")
      .flatMap((a) => a.targetUserIds ?? []);
    const sIds = specificIds.filter((id) =>
      users.some((u) => u.id === id && u.role === "student"),
    );
    const supIds = specificIds.filter((id) =>
      users.some((u) => u.id === id && u.role === "supervisor"),
    );
    setStudentChoice(
      plain.some((a) => a.target === "all_students")
        ? "all"
        : sIds.length
          ? "selected"
          : "none",
    );
    setSupervisorChoice(
      plain.some((a) => a.target === "all_supervisors")
        ? "all"
        : supIds.length
          ? "selected"
          : "none",
    );
    setStudentIds(sIds);
    setSupervisorIds(supIds);
    // Earliest non-empty due date across the current rows (an empty date
    // never sorts first).
    const dates = plain
      .map((a) => a.dueDate)
      .filter((d): d is string => Boolean(d))
      .sort();
    setDueDate(dates[0] ?? "");
    setError("");
    setConfirmRemoval(null);
  }, [open, form?.id]);

  if (!form) return null;

  const invalidSelection =
    (studentChoice === "selected" && studentIds.length === 0) ||
    (supervisorChoice === "selected" && supervisorIds.length === 0);

  const buildInput = (): Parameters<typeof setFormAudience>[0] => ({
    formId: form.id,
    dueDate: dueDate || null,
    students: specOf(studentChoice, studentIds),
    supervisors: specOf(supervisorChoice, supervisorIds),
  });

  const finalLabel = describeAudience(
    studentChoice,
    supervisorChoice,
    studentIds.length,
    supervisorIds.length,
    studentUsers.length,
    supervisorUsers.length,
  );

  async function save() {
    if (!form || pending || invalidSelection) return;
    setPending(true);
    setError("");
    try {
      const input = buildInput();
      // Who loses the form? Compare the current plain audience with the
      // audience about to be saved.
      const plain = formAssignments.filter(
        (a) => a.formId === form.id && !a.reportId && !a.retired,
      );
      const future = recipientIds(input, studentUsers, supervisorUsers);
      const removed = users.filter(
        (u) =>
          plain.some((a) => assignmentAppliesTo(a, u)) && !future.has(u.id),
      );
      const unfinished = removed.filter((u) =>
        formSubmissions.some(
          (s: FormSubmission) =>
            s.userId === u.id &&
            s.formId === form.id &&
            ["in_progress", "needs_revision"].includes(s.status),
        ),
      );
      if (removed.length > 0) {
        setConfirmRemoval({
          removed,
          unfinished: unfinished.length,
          input,
          finalLabel,
        });
        setPending(false);
        return;
      }
      await applySave(input, finalLabel);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not save the assignment. Check your connection, then try again.",
      );
      setPending(false);
    }
  }

  async function applySave(
    input: Parameters<typeof setFormAudience>[0],
    label: string,
  ) {
    if (!form) return;
    setPending(true);
    setError("");
    try {
      setFormAudience(input);
      await flushChanges();
      setConfirmRemoval(null);
      onOpenChange(false);
      toast({
        title: label === audienceRemovedLabel ? "Assignment removed" : "Assignment saved",
        description: `"${form.title}": ${label}.`,
      });
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not save the assignment. Check your connection, then try again.",
      );
    } finally {
      setPending(false);
    }
  }

  const removedNames = confirmRemoval
    ? confirmRemoval.removed
        .slice(0, 3)
        .map((u) => u.name)
        .join(", ") +
      (confirmRemoval.removed.length > 3
        ? ` and ${confirmRemoval.removed.length - 3} more`
        : "")
    : "";

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-[520px]">
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogHeader>
            <DialogTitle className="text-base">Manage assignment</DialogTitle>
            <DialogDescription className="text-xs">
              Who must fill{" "}
              <span className="font-medium text-foreground">{form.title}</span>{" "}
              ({FORM_CATEGORY_LABELS[form.category]})? Saving sets the
              audience to exactly what you pick here.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <GroupPicker
              legend="Students"
              icon={GraduationCap}
              choice={studentChoice}
              onChoice={(c) => {
                setStudentChoice(c);
                if (c === "all" || c === "none") setStudentIds([]);
              }}
              people={studentUsers}
              selectedIds={studentIds}
              onToggle={(id, checked) =>
                setStudentIds((ids) =>
                  checked
                    ? [...ids, id]
                    : ids.filter((x) => x !== id),
                )
              }
            />
            <GroupPicker
              legend="Supervisors"
              icon={Users}
              choice={supervisorChoice}
              onChoice={(c) => {
                setSupervisorChoice(c);
                if (c === "all" || c === "none") setSupervisorIds([]);
              }}
              people={supervisorUsers}
              selectedIds={supervisorIds}
              onToggle={(id, checked) =>
                setSupervisorIds((ids) =>
                  checked
                    ? [...ids, id]
                    : ids.filter((x) => x !== id),
                )
              }
            />
            {invalidSelection && (
              <p className="text-xs text-amber-700">
                Pick at least one person, or choose None for that group.
              </p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="afm-due">
                Due date{" "}
                <span className="text-muted-foreground font-normal">
                  (optional)
                </span>
              </Label>
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-muted-foreground" />
                <Input
                  id="afm-due"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="h-9 max-w-[180px]"
                />
                {dueDate && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 text-[11px] text-muted-foreground"
                    onClick={() => setDueDate("")}
                  >
                    Clear
                  </Button>
                )}
              </div>
            </div>
            <p className="text-[11px] leading-4 text-muted-foreground">
              Removing someone never deletes their answers. Unfinished answers
              are hidden until they are assigned again; submitted answers stay
              readable.
            </p>
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
            <Button
              disabled={pending || invalidSelection}
              onClick={() => void save()}
              className="gap-1.5"
            >
              <CheckCircle2 className="h-4 w-4" /> Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!confirmRemoval}
        onOpenChange={(v) => !v && setConfirmRemoval(null)}
        title={`Remove ${confirmRemoval?.removed.length ?? 0} ${
          confirmRemoval?.removed.length === 1 ? "person" : "people"
        } from this form?`}
        description={
          <>
            <p>
              {removedNames} will no longer see{" "}
              <span className="font-medium">{form.title}</span>.
            </p>
            {!!confirmRemoval?.unfinished && (
              <p className="mt-2">
                {confirmRemoval.unfinished} of them{" "}
                {confirmRemoval.unfinished === 1 ? "has" : "have"} answers
                they haven&rsquo;t finished yet.
              </p>
            )}
            <p className="mt-2">
              Nothing is deleted. Unfinished answers come back if you assign
              them again; submitted answers stay readable.
            </p>
          </>
        }
        confirmLabel="Remove and save"
        destructive
        onConfirm={() => {
          if (confirmRemoval)
            return applySave(confirmRemoval.input, confirmRemoval.finalLabel);
        }}
      />
    </>
  );
}

function specOf(choice: GroupChoice, ids: string[]) {
  if (choice === "none") return "none" as const;
  if (choice === "all") return "all" as const;
  return { userIds: ids };
}

const audienceRemovedLabel = "no one — the assignment was removed";

function describeAudience(
  students: GroupChoice,
  supervisors: GroupChoice,
  studentCount: number,
  supervisorCount: number,
  totalStudents: number,
  totalSupervisors: number,
): string {
  const parts: string[] = [];
  if (students === "all") parts.push(`all ${totalStudents} students`);
  else if (students === "selected")
    parts.push(`${studentCount} selected ${studentCount === 1 ? "student" : "students"}`);
  if (supervisors === "all")
    parts.push(`all ${totalSupervisors} supervisors`);
  else if (supervisors === "selected")
    parts.push(
      `${supervisorCount} selected ${supervisorCount === 1 ? "supervisor" : "supervisors"}`,
    );
  return parts.length ? `assigned to ${parts.join(" and ")}` : audienceRemovedLabel;
}

/** The account ids that will receive the form under `input`. */
function recipientIds(
  input: { students: unknown; supervisors: unknown },
  studentUsers: User[],
  supervisorUsers: User[],
): Set<string> {
  const out = new Set<string>();
  const add = (spec: unknown, pool: User[]) => {
    if (spec === "all") for (const u of pool) out.add(u.id);
    else if (spec && typeof spec === "object")
      for (const id of (spec as { userIds: string[] }).userIds) out.add(id);
  };
  add(input.students, studentUsers);
  add(input.supervisors, supervisorUsers);
  return out;
}

function GroupPicker({
  legend,
  icon: Icon,
  choice,
  onChoice,
  people,
  selectedIds,
  onToggle,
}: {
  legend: string;
  icon: React.ComponentType<{ className?: string }>;
  choice: GroupChoice;
  onChoice: (c: GroupChoice) => void;
  people: User[];
  selectedIds: string[];
  onToggle: (id: string, checked: boolean) => void;
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="flex items-center gap-1.5 text-[13px] font-medium">
        <Icon className="h-4 w-4 text-muted-foreground" /> {legend}
      </legend>
      <div className="grid grid-cols-3 gap-1.5">
        {choiceOptions.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChoice(opt.value)}
            title={opt.description}
            className={cn(
              "rounded-md border px-2 py-1.5 text-[12px] font-medium transition-colors",
              choice === opt.value
                ? "border-primary bg-primary/5 ring-1 ring-inset ring-primary/30"
                : "border-border/60 hover:bg-muted/40",
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>
      {choice === "selected" && (
        <div className="max-h-44 overflow-auto rounded-md border border-border p-1">
          {people.map((u) => (
            <label
              key={u.id}
              className="flex min-h-10 cursor-pointer items-center gap-3 px-2 text-sm hover:bg-muted"
            >
              <input
                type="checkbox"
                checked={selectedIds.includes(u.id)}
                onChange={(e) => onToggle(u.id, e.target.checked)}
              />
              <span className="min-w-0">
                <span className="block truncate">{u.name}</span>
                <span className="text-xs text-muted-foreground">{u.email}</span>
              </span>
            </label>
          ))}
          {people.length === 0 && (
            <p className="p-2 text-sm text-muted-foreground">
              No active people in this group yet.
            </p>
          )}
        </div>
      )}
    </fieldset>
  );
}
