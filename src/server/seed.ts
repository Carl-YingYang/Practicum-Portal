import { randomBytes, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { Document, Packer, Paragraph, TextRun } from "docx";
import { db } from "./database";
import { hashPassword } from "./security";
import { newObjectKey, putObject } from "./storage/object-store";
import { createPortalStore } from "@/domain/portal/engine";
import { snapshot, withoutCredentials } from "@/domain/portal/snapshot";
import { accountUsers, recalculateHours } from "@/lib/prototype";
import { calendarDay, journalHours } from "@/domain/journal-period";
import { todayISODate } from "@/lib/selectors";
import type { Company, Student } from "@/lib/types";

/** Fictional 1-up demo image with an unmistakable DEMO watermark. */
async function demoImage(label: string) {
  const svg = Buffer.from(
    `<svg width="800" height="500" xmlns="http://www.w3.org/2000/svg">
      <rect width="800" height="500" fill="#1e3a5f"/>
      <rect x="24" y="24" width="752" height="452" fill="none" stroke="#94b3d7" stroke-width="6"/>
      <text x="400" y="235" font-family="Arial" font-size="42" fill="#ffffff" text-anchor="middle">FICTIONAL DEMO IMAGE</text>
      <text x="400" y="295" font-family="Arial" font-size="26" fill="#94b3d7" text-anchor="middle">${label}</text>
    </svg>`,
  );
  return sharp(svg).png().toBuffer();
}

/** Fictional demo DOCX (e.g. a lesson-plan attachment). */
async function demoDocx(title: string, lines: string[]) {
  return Packer.toBuffer(
    new Document({
      creator: "Practo Demo",
      title,
      sections: [
        {
          children: [
            new Paragraph({
              children: [
                new TextRun({ text: `FICTIONAL DEMO — ${title}`, bold: true, size: 28 }),
              ],
            }),
            ...lines.map(
              (line) => new Paragraph({ children: [new TextRun(line)] }),
            ),
          ],
        },
      ],
    }),
  );
}

const companyProfile = (
  overrides: Partial<Company> & { id: string; name: string },
): Company => ({
  addressLine: "",
  barangay: "",
  city: "",
  province: "",
  ...overrides,
});

export async function seedPortal(
  reset = false,
  options: { fixtures?: boolean; isolated?: boolean } = {},
) {
  if (reset && process.env.APP_ENV !== "testing")
    throw new Error("Reset is available only with APP_ENV=testing.");
  const existing = await db.portalSchool.count();
  if (existing && !reset) return [];
  const data = snapshot(createPortalStore().getState());
  const today = todayISODate();
  let cs: string[] = [];
  let educ: string[] = [];
  data.schoolIdentity = {
    ...data.schoolIdentity,
    name: "Practo Test Academy",
    shortName: "PTA",
    journalCadence: "weekly",
  };
  data.schools = data.schools
    .filter((s) => s.id === "practo")
    .map((s) => ({ ...s, name: data.schoolIdentity.name, shortName: "PTA" }));

  if (options.fixtures) {
    // Rich six-student fixtures for disposable automated-test databases.
    data.companies = data.companies.slice(0, 6).map((c, i) => ({
      id: c.id,
      name: `Sample Partner ${i + 1}`,
      address: "Sample City, Philippines",
      industry: "Technology",
      contactEmail: `partner${i + 1}@example.test`,
    }));
    for (const [role, profiles] of [
      ["student", data.students],
      ["supervisor", data.supervisors],
      ["coordinator", data.coordinators],
    ] as const) {
      profiles.forEach((p, i) => {
        p.email = `${role}${i + 1}@example.test`;
        p.name = `Sample ${role[0].toUpperCase() + role.slice(1)} ${i + 1}`;
        p.accountStatus = "active";
        p.mustChangePassword = false;
        delete p.password;
      });
    }
    data.students.forEach((s) => {
      s.schoolId = "practo";
      s.startDate = calendarDay(today, -30);
      s.endDate = calendarDay(today, 90);
    });
    data.coordinators.forEach((c) => {
      c.schoolId = "practo";
    });
    if (data.students[5]) data.students[5].requiredHours = 80;
    data.timeLogs = data.students.flatMap((s, index) =>
      Array.from({ length: index === 4 ? 0 : 10 }, (_, i) => {
        const date = calendarDay(today, -14 + i);
        return {
          id: `seed-time-${s.id}-${i}`,
          userId: s.id,
          role: "student" as const,
          clockInAt: `${date}T08:00:00+08:00`,
          clockOutAt: `${date}T16:00:00+08:00`,
          durationMs: 28800000,
          note: "Synthetic attendance for prototype testing",
          createdAt: `${date}T08:00:00+08:00`,
        };
      }),
    );
    data.students = recalculateHours(data.students, data.timeLogs);
    const oldDate = calendarDay(today, -10);
    data.journals = data.students.slice(0, 4).map((s, i) => ({
      id: `seed-journal-${i}`,
      studentId: s.id,
      date: oldDate,
      cadence: "weekly" as const,
      hours: journalHours(data.timeLogs, s.id, oldDate).hours,
      tasks: "Tested the sample portal workflow and documented results.",
      learnings: "Clear feedback helps improve the next submission.",
      status: ["approved", "pending", "rejected", "draft"][i] as
        | "approved"
        | "pending"
        | "rejected"
        | "draft",
      submittedAt: i < 3 ? `${oldDate}T17:00:00+08:00` : null,
      reviewedAt: i === 0 || i === 2 ? `${oldDate}T18:00:00+08:00` : null,
      rejectionReason:
        i === 2 ? "Please include your testing outcomes." : undefined,
      reviewedBy:
        i === 0 || i === 2 ? (s.supervisorId ?? undefined) : undefined,
      createdAt: `${oldDate}T16:00:00+08:00`,
    }));
    data.evaluations = data.evaluations
      .filter((e) => e.studentId !== data.students[4]?.id)
      .map((e) => ({
        ...e,
        term: `${Number(today.slice(0, 4))}-${Number(today.slice(0, 4)) + 1}`,
        createdAt: `${oldDate}T16:00:00+08:00`,
      }));
  } else {
    // Shared demo school: two host organizations, two placement groups, one
    // shared project per group, per-student work in mixed workflow states.
    const northstar = companyProfile({
      id: "demo-northstar",
      name: "Northstar Digital Services",
      addressLine: "24F Northstar Tower, 12 Analytics Drive",
      barangay: "Bagong Ilog",
      city: "Pasig City",
      province: "Metro Manila",
      address: "Pasig City, Metro Manila",
      industry: "Information Technology",
      contactName: "Ramir Delos Santos",
      contactSalutation: "Engr.",
      contactPosition: "Head of Delivery",
      contactPhone: "+63 917 555 0100",
      contactEmail: "hello@northstar.example.test",
      description:
        "A fictional mid-size software services company building internal management systems for partner businesses.",
      history:
        "Northstar Digital Services started in 2015 as a three-person software team and now delivers internal tools for logistics and retail clients.",
      mission:
        "To build dependable internal systems that make partner businesses run smoothly.",
      vision:
        "To be the trusted software partner for growing enterprises in the region.",
      coreValues:
        "Ownership of outcomes\nCraft over shortcuts\nClear communication\nRespect for end users",
      orgStructure:
        "Head of Delivery, two Development Team Leads, one QA Lead, and cross-functional squads of developers, testers and analysts.",
      departments: "Engineering, Quality Assurance, Implementation, Support",
      technology:
        "Web dashboards, relational databases, REST APIs, ticketing and source-control tooling.",
      policies:
        "Clock in at the start of the shift; submit journals weekly; route questions through the assigned team lead.",
      facilities:
        "Assigned development workstations, meeting rooms, testing devices and a quiet room.",
      schoolYear: `${today.slice(0, 4)}-${Number(today.slice(0, 4)) + 1}`,
    });
    const academy = companyProfile({
      id: "demo-academy",
      name: "Sample Learning Academy",
      addressLine: "2 Sampaguita Street",
      barangay: "Malinao",
      city: "Calamba City",
      province: "Laguna",
      address: "Calamba City, Laguna",
      industry: "Education",
      contactName: "Corazon Batalla",
      contactSalutation: "Ms.",
      contactPosition: "Principal",
      contactPhone: "+63 917 555 0200",
      contactEmail: "principal@academy.example.test",
      description:
        "A fictional private basic-education school hosting practice teachers for demonstration lessons.",
      history:
        "Sample Learning Academy opened in 2008 and serves elementary and junior high school learners.",
      mission:
        "To provide learner-centered instruction guided by patient, well-prepared mentors.",
      vision:
        "To be a model community school for practice teaching in the province.",
      coreValues:
        "Patience\nPreparation\nRespect for learners\nContinuous improvement",
      orgStructure:
        "Principal, academic coordinator, grade-level mentors and practice teachers.",
      departments: "Elementary Department, Junior High School Department",
      technology:
        "Smart classrooms, printed and digital instructional materials, learner progress records.",
      policies:
        "Practice teachers submit lesson plans two days ahead; observations are scheduled with the mentor.",
      facilities:
        "Demonstration classroom, library, faculty room, audio-visual room.",
      schoolYear: `${today.slice(0, 4)}-${Number(today.slice(0, 4)) + 1}`,
    });
    data.companies = [northstar, academy];

    data.coordinators = data.coordinators.slice(0, 1).map((c) => ({
      ...c,
      email: "coordinator.demo@example.test",
      name: "DEMO Grace Lim",
      accountStatus: "active",
      mustChangePassword: false,
      schoolId: "practo",
    }));
    delete (data.coordinators[0] as { password?: string }).password;
    data.supervisors = data.supervisors.slice(0, 2).map((s, i) => ({
      ...s,
      email:
        i === 0
          ? "supervisor.tech@example.test"
          : "supervisor.educ@example.test",
      name: i === 0 ? "DEMO Ramil Cruz" : "DEMO Corazon Mates",
      companyId: i === 0 ? northstar.id : academy.id,
      title: i === 0 ? "Development Team Lead" : "Cooperating Teacher",
      accountStatus: "active",
      mustChangePassword: false,
    }));
    delete (data.supervisors[0] as { password?: string }).password;
    delete (data.supervisors[1] as { password?: string }).password;
    const studentSpecs = [
      { email: "student.cs01@example.test", name: "DEMO Dana Cruz", course: "BS Computer Science", company: northstar.id, supervisorIndex: 0, requiredHours: 300 },
      { email: "student.cs02@example.test", name: "DEMO Paolo Reyes", course: "BS Computer Science", company: northstar.id, supervisorIndex: 0, requiredHours: 300 },
      { email: "student.cs03@example.test", name: "DEMO Mika Torres", course: "BS Computer Science", company: northstar.id, supervisorIndex: 0, requiredHours: 300 },
      { email: "student.educ01@example.test", name: "DEMO Ella Bautista", course: "Bachelor of Secondary Education", company: academy.id, supervisorIndex: 1, requiredHours: 200 },
      { email: "student.educ02@example.test", name: "DEMO Noel Mendoza", course: "Bachelor of Elementary Education", company: academy.id, supervisorIndex: 1, requiredHours: 200 },
    ];
    data.students = data.students.slice(0, studentSpecs.length).map((s, i) => {
      const spec = studentSpecs[i];
      const next: Student = {
        ...s,
        email: spec.email,
        name: spec.name,
        course: spec.course,
        companyId: spec.company,
        supervisorId: data.supervisors[spec.supervisorIndex]?.id ?? null,
        requiredHours: spec.requiredHours,
        accountStatus: "active",
        mustChangePassword: false,
        schoolId: "practo",
        startDate: calendarDay(today, -30),
        endDate: calendarDay(today, 90),
      };
      delete (next as { password?: string }).password;
      return next;
    });

    data.placementGroups = [
      {
        id: "demo-group-northstar",
        name: "Northstar Digital Services — BSCS Practicum Group",
        companyId: northstar.id,
        supervisorIds: [data.supervisors[0].id],
        studentIds: data.students.slice(0, 3).map((s) => s.id),
        cycle: `${today.slice(0, 4)}-${Number(today.slice(0, 4)) + 1} 1st Semester`,
        createdAt: `${calendarDay(today, -30)}T08:00:00+08:00`,
      },
      {
        id: "demo-group-academy",
        name: "Sample Learning Academy — Practice Teaching Group",
        companyId: academy.id,
        supervisorIds: [data.supervisors[1].id],
        studentIds: data.students.slice(3, 5).map((s) => s.id),
        cycle: `${today.slice(0, 4)}-${Number(today.slice(0, 4)) + 1} 1st Semester`,
        createdAt: `${calendarDay(today, -30)}T08:00:00+08:00`,
      },
    ];
    cs = data.students.slice(0, 3).map((s) => s.id);
    educ = data.students.slice(3, 5).map((s) => s.id);
    data.sharedProjects = [
      {
        id: "demo-project-portal",
        groupId: "demo-group-northstar",
        title: "Internal Operations Portal Improvement",
        background:
          "Partner teams still track requests in spreadsheets, causing missed follow-ups and duplicated work.",
        requirement:
          "Northstar asked the practicum squad to improve the internal operations portal used by three client teams.",
        objective:
          "Ship measurable improvements to the portal's request tracking, dashboards and reporting.",
        startDate: calendarDay(today, -30),
        endDate: calendarDay(today, 60),
        description:
          "The squad works from one shared backlog. Each intern owns a distinct track and their work is documented separately.",
        technologies: "Web dashboards, PostgreSQL, REST APIs, ticketing tool",
        contributions: [
          {
            studentId: cs[0],
            role: "Interface and dashboard development",
            tasks:
              "Built the request-tracking dashboard, implemented responsive components and connected them to the portal API.",
            outputs:
              "Working dashboard pages, component library updates and interface screenshots.",
          },
          {
            studentId: cs[1],
            role: "Database and data-management tasks",
            tasks:
              "Designed schema changes for request routing, wrote migration scripts and data-quality queries.",
            outputs:
              "Migration scripts, schema diagram and a data-quality report.",
          },
          {
            studentId: cs[2],
            role: "Testing, troubleshooting and documentation",
            tasks:
              "Tested workflows end to end, filed defects with reproduction steps and drafted the user guide.",
            outputs:
              "Test plan, defect log and the first full draft of the user guide.",
          },
        ],
        createdAt: `${calendarDay(today, -30)}T08:00:00+08:00`,
      },
      {
        id: "demo-project-reading",
        groupId: "demo-group-academy",
        title: "Reading Readiness Materials Development",
        background:
          "Grade 1 learners need more leveled reading materials for the remediation hour.",
        requirement:
          "The academy asked the practice teachers to develop and pilot leveled reading packets.",
        objective:
          "Produce and pilot two leveled reading packets with observed lessons.",
        startDate: calendarDay(today, -21),
        endDate: calendarDay(today, 45),
        description:
          "Both practice teachers share the packet requirements; each writes and demonstrates their own lessons.",
        technologies: "Printed big books, flash cards, smart-classroom slides",
        contributions: [
          {
            studentId: educ[0],
            role: "Lesson design and demonstration teaching",
            tasks:
              "Prepared daily lesson plans, demonstrated reading lessons and recorded learner engagement notes.",
            outputs:
              "Lesson plans, demonstration notes and engagement observations.",
          },
          {
            studentId: educ[1],
            role: "Materials development and assessment",
            tasks:
              "Produced flash cards and comprehension checks; administered the pre-assessment.",
            outputs:
              "Flash card sets, comprehension checks and the pre-assessment record.",
          },
        ],
        createdAt: `${calendarDay(today, -21)}T08:00:00+08:00`,
      },
    ];

    // Attendance: cs01 completed the requirement, cs02 in progress, cs03 has a
    // running session that must stay excluded from completed totals.
    const logs: typeof data.timeLogs = [];
    const pushLogs = (studentId: string, days: number[], note: string) => {
      days.forEach((offset, i) => {
        const date = calendarDay(today, offset);
        logs.push({
          id: `demo-time-${studentId}-${i}`,
          userId: studentId,
          role: "student",
          clockInAt: `${date}T08:00:00+08:00`,
          clockOutAt: `${date}T16:00:00+08:00`,
          durationMs: 28800000,
          note,
          createdAt: `${date}T08:00:00+08:00`,
        });
      });
    };
    pushLogs(cs[0], Array.from({ length: 39 }, (_, i) => -39 + i), "DEMO completed practicum attendance");
    pushLogs(cs[1], Array.from({ length: 10 }, (_, i) => -14 + i), "DEMO attendance");
    pushLogs(cs[2], Array.from({ length: 5 }, (_, i) => -9 + i), "DEMO attendance");
    pushLogs(educ[0], Array.from({ length: 8 }, (_, i) => -12 + i), "DEMO practice teaching attendance");
    pushLogs(educ[1], Array.from({ length: 4 }, (_, i) => -8 + i), "DEMO practice teaching attendance");
    logs.push({
      id: "demo-time-running",
      userId: cs[2],
      role: "student",
      clockInAt: `${today}T09:00:00+08:00`,
      clockOutAt: null,
      durationMs: null,
      note: "DEMO running session",
      createdAt: `${today}T09:00:00+08:00`,
    });
    data.timeLogs = logs;
    data.students = recalculateHours(data.students, data.timeLogs);

    const journalFor = (
      index: number,
      studentId: string,
      offset: number,
      status: "approved" | "pending" | "draft",
      tasks: string,
      learnings: string,
    ) => {
      const date = calendarDay(today, offset);
      return {
        id: `demo-journal-${index}`,
        studentId,
        date,
        cadence: "weekly" as const,
        hours: journalHours(data.timeLogs, studentId, date).hours,
        tasks,
        learnings,
        status,
        submittedAt: status === "draft" ? null : `${date}T17:00:00+08:00`,
        reviewedAt: status === "approved" ? `${date}T18:00:00+08:00` : null,
        rejectionReason: undefined,
        reviewedBy:
          status === "approved"
            ? (data.students.find((s) => s.id === studentId)?.supervisorId ??
              undefined)
            : undefined,
        createdAt: `${date}T16:00:00+08:00`,
      };
    };
    data.journals = [
      journalFor(0, cs[0], -14, "approved", "Shipped the request-tracking dashboard and reviewed it with the team lead.", "Breaking work into reviewable slices kept the feedback loop short."),
      journalFor(1, cs[0], -7, "pending", "Refactored the routing queries with the database track and updated the API.", "Query plans depend on how filters are indexed."),
      journalFor(2, cs[1], -7, "pending", "Wrote migration scripts for request routing and validated them on a staging copy.", "Migrations need reversible steps before production."),
      journalFor(3, cs[1], -3, "draft", "Started the data-quality report for duplicated requests.", "Clear criteria make the report actionable."),
      journalFor(4, cs[2], -14, "approved", "Ran the first end-to-end test pass and filed nine defects.", "Reproduction steps are the most important part of a defect report."),
      journalFor(5, educ[0], -7, "pending", "Demonstrated two reading lessons and recorded engagement notes.", "Short, varied activities keep young learners focused."),
      journalFor(6, educ[1], -3, "draft", "Prepared flash cards and the comprehension checks for next week.", "Materials must match the learners' reading level."),
    ];
    const term = `${Number(today.slice(0, 4))}-${Number(today.slice(0, 4)) + 1}`;
    data.evaluations = [
      {
        id: "demo-evaluation-cs01",
        studentId: cs[0],
        supervisorId: data.supervisors[0].id,
        term,
        qualityOfWork: 5,
        jobKnowledge: 4,
        dependability: 5,
        strengths:
          "Delivered the dashboard slice on schedule and responded to review feedback quickly.",
        weaknesses:
          "Can underestimate testing time when features look small.",
        recommendations:
          "Keep writing down assumptions before coding; share them in standup.",
        status: "submitted",
        submittedAt: `${calendarDay(today, -10)}T17:00:00+08:00`,
        createdAt: `${calendarDay(today, -10)}T16:00:00+08:00`,
      },
      {
        id: "demo-evaluation-educ01",
        studentId: educ[0],
        supervisorId: data.supervisors[1].id,
        term,
        qualityOfWork: 4,
        jobKnowledge: 4,
        dependability: 4,
        strengths:
          "Well-prepared lesson plans and patient classroom management.",
        weaknesses:
          "Pacing runs long during the practice part of the lesson.",
        recommendations:
          "Use a visible timer during learner practice activities.",
        status: "submitted",
        submittedAt: `${calendarDay(today, -9)}T17:00:00+08:00`,
        createdAt: `${calendarDay(today, -9)}T16:00:00+08:00`,
      },
    ];
  }

  data.formAssignments = data.formAssignments.map((a) => ({
    ...a,
    dueDate: calendarDay(today, 7),
  }));
  data.formSubmissions = [];
  data.activity = [];
  const users = accountUsers(data);
  const credentials = users.map((u) => ({
    name: u.name,
    email: u.email,
    role: u.role,
    password: `Test-${randomBytes(16).toString("hex")}`,
    id: u.id,
  }));
  const hashes = await Promise.all(
    credentials.map((c) => hashPassword(c.password)),
  );
  await db.$transaction(
    async (tx) => {
      if (reset) {
        await tx.practicumAssignment.deleteMany();
        await tx.practicumTemplateVersion.deleteMany();
        await tx.practicumTemplate.deleteMany();
        await tx.practicumReport.deleteMany();
        await tx.portalSchool.deleteMany();
        await tx.portalLoginAttempt.deleteMany();
      }
      await tx.portalSchool.create({
        data: {
          id: "practo",
          name: data.schoolIdentity.name,
          stateJson: JSON.stringify(withoutCredentials(data)),
        },
      });
      for (const [index, u] of users.entries())
        await tx.portalAccount.create({
          data: {
            id: u.id,
            schoolId: "practo",
            profileId: (u.studentId ?? u.supervisorId ?? u.coordinatorId)!,
            role: u.role,
            email: u.email,
            passwordHash: hashes[index],
            status: u.accountStatus ?? "active",
            isDemo: true,
          },
        });
      // A separate school proves that scoped APIs do not leak records across
      // schools. Only disposable test databases seed it.
      if (options.isolated) {
        const isolated = structuredClone(data);
        isolated.students = [];
        isolated.supervisors = [];
        isolated.journals = [];
        isolated.timeLogs = [];
        isolated.evaluations = [];
        isolated.formSubmissions = [];
        isolated.formAssignments = [];
        isolated.placementGroups = [];
        isolated.sharedProjects = [];
        isolated.coordinators = [
          {
            ...data.coordinators[0],
            id: "isolated-coord",
            schoolId: "isolated-school",
            name: "Isolated Test Coordinator",
            email: "isolated@example.test",
          },
        ];
        isolated.schools = [
          {
            ...data.schools[0],
            id: "isolated-school",
            name: "Isolated Test Academy",
          },
        ];
        await tx.portalSchool.create({
          data: {
            id: "isolated-school",
            name: "Isolated Test Academy",
            stateJson: JSON.stringify(isolated),
          },
        });
        const secret = `Test-${randomBytes(16).toString("hex")}`;
        await tx.portalAccount.create({
          data: {
            id: "u-coord-isolated-coord",
            profileId: "isolated-coord",
            schoolId: "isolated-school",
            role: "coordinator",
            email: "isolated@example.test",
            passwordHash: await hashPassword(secret),
          },
        });
        credentials.push({
          name: "Isolated Test Coordinator",
          email: "isolated@example.test",
          role: "coordinator",
          password: secret,
          id: "u-coord-isolated-coord",
        });
      }
    },
    { timeout: 20000 },
  );

  // Demo school only: publish the pilot format and assign reports so every
  // workspace opens with real records to test.
  if (!options.fixtures) {
    const coordinatorAccount = await db.portalAccount.findFirst({
      where: { schoolId: "practo", role: "coordinator" },
    });
    if (coordinatorAccount) {
      const bytes = await readFile(
        join(process.cwd(), "public/templates/practicum-pilot.docx"),
      );
      const mime =
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      const templateId = "demo-template-pilot";
      const wordKey = newObjectKey("practo", `template-${templateId}`, "docx");
      await putObject(wordKey, new Uint8Array(bytes), mime);
      const content = (await import("@/domain/templates/model")).pilotContent();
      const publishedForm = data.formDocuments.find(
        (f) => f.status === "published" && !f.trashedAt,
      );
      for (const section of content.sections)
        if (section.kind === "forms")
          section.formIds = publishedForm ? [publishedForm.id] : [];
      // Include the shared-project section so assigned reports carry the
      // placement group's project context; layout sync maps its placeholder.
      const { sectionTemplates } = await import("@/domain/reports/model");
      const project = sectionTemplates.find((t) => t.key === "project");
      if (project)
        content.sections.push({
          key: project.key,
          title: project.title,
          instructions: project.prompt,
          kind: project.kind,
          required: project.required,
          respondent: "student",
          pageBreak: true,
          formIds: [],
          ...(project.prompts ? { prompts: project.prompts } : {}),
        });
      await db.practicumTemplate.create({
        data: {
          id: templateId,
          schoolId: "practo",
          ownerId: coordinatorAccount.id,
          draftJson: JSON.stringify(content),
          wordName: "practicum-pilot.docx",
          wordKey,
          wordSize: bytes.length,
        },
      });
      const { publishTemplate, templateResponse, syncTemplateLayout } =
        await import("./templates/service");
      // The pilot Word file predates the shared-project section; sync injects
      // the section_* placeholders for the full section catalog first.
      await syncTemplateLayout(templateId, coordinatorAccount, 0);
      await publishTemplate(templateId, coordinatorAccount, 1);
      const published = await templateResponse(templateId, coordinatorAccount);
      const versionId = published.versions[0]?.id;
      if (versionId) {
        const { assignTemplate } = await import("./templates/assignments");
        const { reportIds } = await assignTemplate(
          templateId,
          coordinatorAccount,
          {
            versionId,
            studentIds: [...cs, educ[0]],
            dueDate: calendarDay(today, 14),
          },
        );
        // Fictional evidence on the first assigned report.
        const reportId = reportIds[0];
        if (reportId) {
          const report = await db.practicumReport.findUnique({
            where: { id: reportId },
          });
          const state = report
            ? (JSON.parse(report.stateJson) as {
                content: {
                  sections: {
                    id: string;
                    template: string;
                    body: string;
                    status: string;
                  }[];
                };
              })
            : null;
          const pictorial = state?.content.sections.find(
            (s) => s.template === "pictorial",
          );
          const outputs = state?.content.sections.find(
            (s) => s.template === "outputs",
          );
          const files: {
            sectionId: string;
            name: string;
            caption: string;
            bytes: Buffer;
            mime: string;
            ext: string;
          }[] = [];
          if (pictorial)
            files.push({
              sectionId: pictorial.id,
              name: "demo-team-workspace.png",
              caption:
                "DEMO image — the squad workstation during sprint review.",
              bytes: await demoImage("Northstar workspace — sprint review"),
              mime: "image/png",
              ext: "png",
            });
          if (outputs)
            files.push({
              sectionId: outputs.id,
              name: "demo-portal-dashboard.png",
              caption:
                "DEMO image — request-tracking dashboard sample output.",
              bytes: await demoImage("Portal dashboard sample output"),
              mime: "image/png",
              ext: "png",
            });
          const educReportId = reportIds[3];
          const educReport = educReportId
            ? await db.practicumReport.findUnique({
                where: { id: educReportId },
              })
            : null;
          const educOutputs = educReport
            ? (
                JSON.parse(educReport.stateJson) as {
                  content: { sections: { id: string; template: string }[] };
                }
              ).content.sections.find((s) => s.template === "outputs")
            : null;
          if (educOutputs)
            files.push({
              sectionId: educOutputs.id,
              name: "demo-lesson-plan.docx",
              caption: "DEMO attachment — sample reading lesson plan.",
              bytes: await demoDocx("Reading Lesson Plan", [
                "Grade 1 — Reading Readiness (fictional demo document)",
                "Objective: identify beginning sounds in three-letter words.",
                "Procedure: song warm-up, guided reading, learner practice.",
                "Assessment: comprehension check with picture cards.",
              ]),
              mime,
              ext: "docx",
            });
          for (const f of files) {
            const targetReportId = f.ext === "docx" ? educReportId : reportId;
            if (!targetReportId) continue;
            const storageKey = newObjectKey(
              "practo",
              `report-${targetReportId}`,
              f.ext,
            );
            await putObject(storageKey, new Uint8Array(f.bytes), f.mime);
            await db.reportAsset.create({
              data: {
                id: crypto.randomUUID(),
                reportId: targetReportId,
                sectionId: f.sectionId,
                name: f.name,
                mime: f.mime,
                kind: "evidence",
                contentHash: createHash("sha256")
                  .update(f.bytes)
                  .digest("hex"),
                storageKey,
                caption: f.caption,
                size: f.bytes.length,
                order: 0,
              },
            });
          }
          if (state) {
            for (const f of files.filter((x) => x.ext === "png")) {
              const section = state.content.sections.find(
                (s) => s.id === f.sectionId,
              );
              if (section)
                section.body = `${f.caption} Evidence images are embedded in the exported document automatically.`;
            }
            await db.practicumReport.update({
              where: { id: reportId },
              data: { stateJson: JSON.stringify(state) },
            });
          }
        }
      }
    }
  }
  return credentials;
}
