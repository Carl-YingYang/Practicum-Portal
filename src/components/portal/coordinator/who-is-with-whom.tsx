"use client";

import * as React from "react";
import { PageHeader } from "@/components/portal/layout/page-header";
import { SectionCard } from "@/components/portal/shared/section-card";
import { Badge } from "@/components/portal/shared/badges";
import { UnassignedBadge } from "@/components/portal/shared/badges";
import { useAppStore } from "@/store/use-app-store";
import type { Student, Supervisor } from "@/lib/types";

function hoursOf(students: Student[], supervisorId: string) {
  return students
    .filter((s) => s.supervisorId === supervisorId)
    .reduce((sum, s) => sum + (s.loggedHours ?? 0), 0);
}

/** Coordinator "Who is with whom": unassigned students first, then every
 * supervisor with their interns and combined hours. Readable at a glance. */
export function WhoIsWithWhom() {
  const students = useAppStore((s) => s.students);
  const supervisors = useAppStore((s) => s.supervisors);
  const companies = useAppStore((s) => s.companies);
  const navigate = useAppStore((s) => s.navigate);

  const unassigned = students.filter(
    (s) => !s.supervisorId && s.status === "active",
  );
  const withSupervisor = students.filter(
    (s) => s.supervisorId && s.status === "active",
  );
  const activeSupervisors = supervisors.filter(
    (sup) => withSupervisor.some((s) => s.supervisorId === sup.id),
  );
  const sortedSupervisors = [...activeSupervisors].sort(
    (a, b) =>
      hoursOf(withSupervisor, b.id) - hoursOf(withSupervisor, a.id) ||
      withSupervisor.filter((s) => s.supervisorId === b.id).length -
        withSupervisor.filter((s) => s.supervisorId === a.id).length,
  );

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 pb-24 pt-4 @container">
      <PageHeader showBack breadcrumb="Students" />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
          Who is with whom
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Students without a supervisor come first. Then every supervisor with
          their interns and combined hours.
        </p>
      </div>

      <SectionCard
        title={`Waiting for placement (${unassigned.length})`}
        description="Assign a company and supervisor from the student's page."
      >
        {unassigned.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Every active student has a supervisor.
          </p>
        ) : (
          <ul className="grid gap-2">
            {unassigned.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() =>
                    navigate("coordinator.student-view", { studentId: s.id })
                  }
                  className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-left text-sm hover:border-primary"
                >
                  <span className="min-w-0 truncate font-medium">{s.name}</span>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    {s.course}
                    <UnassignedBadge />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {sortedSupervisors.map((sup: Supervisor) => {
        const interns = withSupervisor.filter((s) => s.supervisorId === sup.id);
        const company = companies.find((c) => c.id === sup.companyId);
        return (
          <SectionCard
            key={sup.id}
            title={sup.name}
            description={`${company?.name ?? "No company"} · ${interns.length} ${
              interns.length === 1 ? "intern" : "interns"
            } · ${Math.round(hoursOf(withSupervisor, sup.id) * 10) / 10} h combined`}
          >
            <ul className="grid gap-2">
              {interns.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() =>
                      navigate("coordinator.student-view", { studentId: s.id })
                    }
                    className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-card px-3 py-2 text-left text-sm hover:border-primary"
                  >
                    <span className="min-w-0 truncate font-medium">{s.name}</span>
                    <span className="flex items-center gap-2 text-xs text-muted-foreground">
                      {s.loggedHours.toFixed(0)} / {s.requiredHours} h
                      <Badge tone="teal">{s.section || s.course}</Badge>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </SectionCard>
        );
      })}
    </div>
  );
}
