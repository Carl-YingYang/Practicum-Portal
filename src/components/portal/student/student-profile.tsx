"use client";

import * as React from "react";
import { ChangePasswordCard } from "@/components/portal/shared/change-password-card";
import { PageHeader } from "@/components/portal/layout/page-header";
import { SectionCard } from "@/components/portal/shared/section-card";
import { ProgressRing } from "@/components/portal/shared/progress-ring";
import { useAppStore } from "@/store/use-app-store";
import { flushChanges } from "@/client/portal-client";
import {
  getCompany,
  getStudent,
  getSupervisor,
  hoursPercent,
} from "@/lib/selectors";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/portal/shared/form-field";
import { SchoolIdentityCard } from "@/components/portal/shared/school-identity-card";
import { ReferenceFileCard } from "@/components/portal/shared/reference-file-card";
import { signOut } from "@/client/portal-client";
import { useActionRunner } from "@/components/portal/shared/action-feedback";
import {
  Building2,
  BriefcaseBusiness,
  GraduationCap,
  Hash,
  LogOut,
  Mail,
  Pencil,
  ShieldCheck,
  User,
  X,
} from "lucide-react";

export function StudentProfile() {
  const currentUser = useAppStore((s) => s.currentUser);
  const students = useAppStore((s) => s.students);
  const companies = useAppStore((s) => s.companies);
  const supervisors = useAppStore((s) => s.supervisors);
  const updateStudent = useAppStore((s) => s.updateStudent);
  const logout = useAppStore((s) => s.logout);
  const runAction = useActionRunner();
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState({
    name: "",
    studentNumber: "",
    course: "",
    section: "",
    position: "",
  });

  const student = getStudent(students, currentUser?.studentId);
  if (!student || !currentUser) return null;

  const company = getCompany(companies, student.companyId);
  const supervisor = getSupervisor(supervisors, student.supervisorId);
  const pct = hoursPercent(student);

  // Only the details the student owns. Company, supervisor and required
  // hours describe the placement — the coordinator manages those.
  function startEdit() {
    if (!student) return;
    setDraft({
      name: student.name,
      studentNumber: student.studentNumber,
      course: student.course,
      section: student.section ?? "",
      position: student.position ?? "",
    });
    setEditing(true);
  }
  const detailsReady =
    draft.name.trim().length > 0 &&
    draft.studentNumber.trim().length > 0 &&
    draft.course.trim().length > 0;
  async function saveDetails() {
    if (!student) return;
    const ok = await runAction({
      working: "Saving your details...",
      success: "Details saved. Journals, forms and exports will use them.",
      errorHint:
        "Your correction was not saved. Check your connection, then try again.",
      action: async () => {
        updateStudent(student.id, {
          name: draft.name.trim(),
          studentNumber: draft.studentNumber.trim(),
          course: draft.course.trim(),
          section: draft.section.trim(),
          position: draft.position.trim(),
        });
        await flushChanges();
      },
    });
    if (ok) setEditing(false);
  }

  return (
    <>
      <PageHeader
        breadcrumb="Profile"
        description="Your account details and practicum placement."
      />

      {/* Your school — full identity block, cross-platform. */}
      <SchoolIdentityCard variant="full" className="mb-6" />

      {/* School reference document — the coordinator uploads one shared file. */}
      <ReferenceFileCard className="mb-6" />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* My Account */}
        <div className="lg:col-span-2">
          <SectionCard
            title="My account"
            description="Personal and practicum placement details"
          >
            <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
              {/* Hours progress */}
              <div className="gradient-tint relative flex shrink-0 flex-col items-center gap-2 overflow-hidden rounded-xl border border-border bg-muted/30 p-5">
                <ProgressRing
                  value={pct}
                  size={104}
                  label="complete"
                />
                <p className="text-center text-xs text-muted-foreground">
                  <span className="stat-number-gradient font-semibold">
                    {student.loggedHours}h
                  </span>{" "}
                  of {student.requiredHours}h
                </p>
                <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                  <span className="dot-pulse h-1.5 w-1.5 rounded-full bg-primary" />
                  Active
                </span>
              </div>

              {/* Details grid — editable identity, read-only placement */}
              {editing ? (
                <div className="flex-1">
                  <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
                    <FormField label="Full name" required>
                      <Input
                        value={draft.name}
                        maxLength={120}
                        onChange={(e) =>
                          setDraft({ ...draft, name: e.target.value })
                        }
                      />
                    </FormField>
                    <FormField label="Student number" required>
                      <Input
                        value={draft.studentNumber}
                        maxLength={150}
                        onChange={(e) =>
                          setDraft({ ...draft, studentNumber: e.target.value })
                        }
                      />
                    </FormField>
                    <FormField label="Course" required>
                      <Input
                        value={draft.course}
                        maxLength={30000}
                        onChange={(e) =>
                          setDraft({ ...draft, course: e.target.value })
                        }
                      />
                    </FormField>
                    <FormField
                      label="Section"
                      hint="Optional — e.g. BSCS 3-1"
                    >
                      <Input
                        value={draft.section}
                        maxLength={30000}
                        onChange={(e) =>
                          setDraft({ ...draft, section: e.target.value })
                        }
                      />
                    </FormField>
                    <FormField
                      label="Position"
                      hint="Your role at the company"
                    >
                      <Input
                        value={draft.position}
                        maxLength={30000}
                        onChange={(e) =>
                          setDraft({ ...draft, position: e.target.value })
                        }
                      />
                    </FormField>
                  </div>
                  <p className="mt-3 text-xs text-muted-foreground">
                    Company, supervisor and required hours are set by your
                    coordinator — ask them about placement changes.
                  </p>
                  <div className="mt-4 flex gap-2">
                    <Button onClick={() => void saveDetails()} disabled={!detailsReady}>
                      Save details
                    </Button>
                    <Button variant="ghost" onClick={() => setEditing(false)}>
                      <X className="size-4" />
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <dl className="grid flex-1 grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
                  <DetailItem
                    icon={User}
                    label="Full name"
                    value={student.name}
                  />
                  <DetailItem
                    icon={Mail}
                    label="Email"
                    value={student.email}
                    mono
                  />
                  <DetailItem
                    icon={Hash}
                    label="Student number"
                    value={student.studentNumber}
                    mono
                  />
                  <DetailItem
                    icon={GraduationCap}
                    label="Course"
                    value={student.course}
                  />
                  <DetailItem
                    label="Section"
                    value={student.section || "—"}
                  />
                  <DetailItem
                    icon={BriefcaseBusiness}
                    label="Position"
                    value={student.position || "—"}
                  />
                  <DetailItem
                    icon={Building2}
                    label="Company"
                    value={company?.name ?? "—"}
                  />
                  <DetailItem
                    icon={ShieldCheck}
                    label="Supervisor"
                    value={supervisor?.name ?? "Unassigned"}
                  />
                  <DetailItem
                    label="Required hours"
                    value={`${student.requiredHours}h`}
                  />
                  <DetailItem
                    label="Hours logged"
                    value={`${student.loggedHours}h (${pct}%)`}
                  />
                </dl>
              )}
            </div>
            {!editing && (
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <Button variant="outline" onClick={startEdit}>
                  <Pencil className="size-4" />
                  Edit personal details
                </Button>
                <p className="text-xs text-muted-foreground">
                  Spotted a typo? Fix it here — every journal, form and
                  download pre-fills from these details.
                </p>
              </div>
            )}
          </SectionCard>
        </div>

        {/* Change Password + Logout */}
        <div className="space-y-6">
          <ChangePasswordCard />

          <Card className="gap-0 p-5">
            <h2 className="text-base font-semibold text-foreground">
              Sign out
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              End your session and return to the sign-in screen.
            </p>
            <Button
              variant="outline"
              className="mt-4 w-full"
              onClick={() => {
                void runAction({
                  confirm: {
                    title: "Sign out?",
                    description:
                      "Unsaved changes are saved first, then you return to the sign-in page.",
                    confirmLabel: "Sign out",
                  },
                  working: "Saving your changes and signing out...",
                  success: "Signed out.",
                  action: () => signOut(),
                  errorHint:
                    "You are still signed in. Check your connection, then try again.",
                });
              }}
            >
              <LogOut className="h-4 w-4" /> Sign out
            </Button>
          </Card>
        </div>
      </div>
    </>
  );
}

function DetailItem({
  icon: Icon,
  label,
  value,
  mono,
}: {
  icon?: typeof User;
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="item-rise min-w-0 rounded-lg border border-transparent px-2.5 py-2 transition-colors hover:border-border hover:bg-muted/40">
      <dt className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {Icon && <Icon className="h-3.5 w-3.5" />}
        {label}
      </dt>
      <dd
        className={`mt-1 truncate text-sm font-medium text-foreground ${
          mono ? "font-mono" : ""
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

export default StudentProfile;
