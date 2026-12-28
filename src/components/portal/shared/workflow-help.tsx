"use client";
import { useState } from "react";
import { useAppStore } from "@/store/use-app-store";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { CircleHelp } from "lucide-react";

/**
 * Short how-to guide for the features that exist today.
 * Max 5 steps per role, plain words, no developer terms.
 */
const STEPS: Record<string, string[]> = {
  coordinator: [
    "Add students and supervisors in Accounts. New sign-ups also wait for your approval there.",
    "Choose who works with whom in Students & Supervisors. Each student needs one supervisor.",
    "Build forms in Forms, then send them to students or supervisors.",
    "Watch progress in Students. You can see total hours and who has no supervisor yet.",
    "Review work in Journals, Evaluations and Timesheets. On a phone, find them under More.",
  ],
  supervisor: [
    "Accept or decline student requests in Requests. Students you accept appear in My Interns.",
    "Open My Interns to see each student's hours and records.",
    "Review journals in Journals. Approve them, or send them back with a comment.",
    "Open Forms to answer anything assigned to you.",
    "Write an evaluation for each intern in Evaluations.",
  ],
  student: [
    "Add your supervisor in Connect. Send the request and wait for their approval.",
    "Clock in and out every workday in Time Clock. Add your breaks — they do not count as work time.",
    "Write a short journal for each workday in Journals. Your supervisor reads and approves it.",
    "Open Forms to answer anything assigned to you. See your scores in Evaluations.",
    "Keep your Profile up to date.",
  ],
};

const ROLE_LABEL: Record<string, string> = {
  coordinator: "Coordinator",
  supervisor: "Supervisor",
  student: "Student",
};

export function WorkflowHelp() {
  const [open, setOpen] = useState(false);
  const role = useAppStore((s) => s.currentUser?.role);
  const steps = STEPS[role ?? "student"] ?? STEPS.student;
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        aria-label="How to use Practo"
      >
        <CircleHelp className="size-4" />
        <span className="hidden sm:inline">How to use</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>How to use Practo</DialogTitle>
            <DialogDescription>
              {ROLE_LABEL[role ?? "student"] ?? "Student"} guide. You can open
              this again anytime under the question mark button.
            </DialogDescription>
          </DialogHeader>
          <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed">
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <div className="rounded-lg bg-muted p-3 text-sm">
            <strong>Forgot what a status means?</strong>
            <p className="mt-1">
              Draft = still editing. Pending = waiting for a review. Approved =
              done and accepted. Needs revision = fix it and send it again.
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            Your answers and journals save while you type. If you lose
            connection, your text is kept and you can try again.
          </p>
        </DialogContent>
      </Dialog>
    </>
  );
}
