"use client";

import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { useAppStore } from "@/store/use-app-store";
import {
  assignedFormsForUser,
  submissionFor,
} from "@/lib/selectors";
import type { Role } from "@/lib/types";

/**
 * FirstUseChecklist — a short per-role checklist on the Home screen.
 *
 * Items tick themselves off as the person actually does them (data-driven,
 * never faked). It can be dismissed (X) and never comes back on that
 * device. When every item is ticked it disappears on its own.
 */
const storageKey = (role: string) => `practo:first-use-dismissed:${role}`;

export function FirstUseChecklist({ role }: { role: Role }) {
  const state = useAppStore();
  const {
    currentUser: user,
    students,
    supervisors,
    journals,
    timeLogs,
    evaluations,
    formDocuments,
    formAssignments,
    formSubmissions,
  } = state;
  const [dismissed, setDismissed] = useState<boolean | null>(null);

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(storageKey(role)) === "1");
    } catch {
      setDismissed(false);
    }
  }, [role]);

  if (!user || dismissed !== false) return null;

  const student = students.find((s) => s.id === user.studentId);
  const myStudentIds = students
    .filter((s) => s.supervisorId === user.supervisorId)
    .map((s) => s.id);

  const items: { label: string; done: boolean }[] = [];
  if (role === "student" && student) {
    items.push({
      label: "Connect to your supervisor",
      done: Boolean(student.supervisorId),
    });
    items.push({
      label: "Clock in and out once",
      done: timeLogs.some((t) => t.userId === student.id),
    });
    items.push({
      label: "Write your first journal",
      done: journals.some((j) => j.studentId === student.id),
    });
    const assigned = assignedFormsForUser(formDocuments, formAssignments, user);
    if (assigned.length > 0) {
      items.push({
        label: "Answer your first form",
        done: assigned.some(
          ({ form }) =>
            submissionFor(formSubmissions, form.id, user.id)?.status &&
            submissionFor(formSubmissions, form.id, user.id)?.status !==
              "not_started",
        ),
      });
    }
  } else if (role === "supervisor") {
    items.push({
      label: "See your interns on My Interns",
      done: myStudentIds.length > 0,
    });
    items.push({
      label: "Review a journal",
      done: journals.some(
        (j) =>
          myStudentIds.includes(j.studentId) &&
          (j.status === "approved" || j.status === "rejected"),
      ),
    });
    const assigned = assignedFormsForUser(formDocuments, formAssignments, user);
    if (assigned.length > 0) {
      items.push({
        label: "Answer your first form",
        done: assigned.some(
          ({ form }) =>
            submissionFor(formSubmissions, form.id, user.id)?.status &&
            submissionFor(formSubmissions, form.id, user.id)?.status !==
              "not_started",
        ),
      });
    }
    items.push({
      label: "Write an evaluation",
      done: evaluations.some((e) => myStudentIds.includes(e.studentId)),
    });
  } else if (role === "coordinator") {
    items.push({
      label: "Add a student account",
      done: students.length > 0,
    });
    items.push({
      label: "Add a supervisor account",
      done: supervisors.length > 0,
    });
    items.push({
      label: "Place a student with a supervisor",
      done: students.some((s) => s.supervisorId),
    });
    items.push({
      label: "Create your first form",
      done: formDocuments.length > 0,
    });
  }

  if (items.length === 0) return null;
  const doneCount = items.filter((i) => i.done).length;
  if (doneCount === items.length) return null; // All set — no need to show.

  const dismiss = () => {
    try {
      localStorage.setItem(storageKey(role), "1");
    } catch {
      /* ignore private-mode failures */
    }
    setDismissed(true);
  };

  return (
    <section className="editorial-sheet" aria-label="Get started checklist">
      <div className="editorial-section-heading">
        <h2>Get started</h2>
        <span>
          {doneCount} of {items.length} done
        </span>
      </div>
      <ul className="px-5 pb-2">
        {items.map((item) => (
          <li
            key={item.label}
            className="flex items-center gap-3 border-b border-border/40 py-3 last:border-0"
          >
            <span
              aria-hidden
              className={
                "flex size-5 shrink-0 items-center justify-center rounded-full ring-1 " +
                (item.done
                  ? "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900/50"
                  : "bg-muted text-muted-foreground ring-border")
              }
            >
              {item.done ? <Check className="size-3.5" /> : null}
            </span>
            <span
              className={
                "min-w-0 flex-1 text-sm " +
                (item.done
                  ? "text-muted-foreground line-through"
                  : "font-medium")
              }
            >
              {item.label}
            </span>
            <span className="sr-only">{item.done ? "Done" : "To do"}</span>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-3 px-5 pb-5">
        <p className="text-xs text-muted-foreground">
          This list ticks itself off as you work.
        </p>
        <button
          type="button"
          onClick={dismiss}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:text-foreground"
          aria-label="Dismiss the get started checklist"
        >
          <X className="size-3.5" />
          Dismiss
        </button>
      </div>
    </section>
  );
}
