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
    // Shared demo school: exactly three fictional accounts (coordinator,
    // supervisor, student) with internally consistent records for a single
    // placement. Richer disposable fixtures use the --fixtures mode instead.
    const demoCompany = companyProfile({
      id: "demo-law-office",
      name: "Demo Law Office",
      addressLine: "18 Rizal Street",
      barangay: "Poblacion",
      city: "Makati City",
      province: "Metro Manila",
      address: "Makati City, Metro Manila",
      industry: "Legal Services",
      contactName: "Marisol Ventura",
      contactSalutation: "Atty.",
      contactPosition: "Managing Partner",
      contactPhone: "+63 917 555 0300",
      contactEmail: "hello@demolaw.example.test",
      description:
        "A fictional litigation and corporate-services law office hosting one practicum student for document and case-support work.",
      history:
        "Demo Law Office opened in 2012 as a two-partner litigation practice and now handles corporate compliance and case preparation for small businesses.",
      mission:
        "To give small businesses dependable and affordable legal support.",
      vision:
        "To be the approachable neighborhood law office clients recommend.",
      coreValues:
        "Integrity in every filing\nDiligent case preparation\nClear client communication\nRespect for confidentiality",
      orgStructure:
        "Managing Partner, one Associate Attorney, a paralegal team of three and an administrative support staff of two.",
      departments: "Litigation, Corporate Services, Paralegal, Administration",
      technology:
        "Case-management software, e-filing portals, document templates, a scanner station and a records room.",
      policies:
        "Log attendance daily; prepare case folders before hearings; never discuss client matters outside the office.",
      facilities:
        "Assigned workroom desk, law library, records room and a scanner station.",
      schoolYear: `${today.slice(0, 4)}-${Number(today.slice(0, 4)) + 1}`,
    });
    data.companies = [demoCompany];

    data.coordinators = data.coordinators.slice(0, 1).map((c) => ({
      ...c,
      id: "demo-coordinator",
      email: "coordinator@demo.test",
      name: "DEMO Grace Lim",
      accountStatus: "active",
      mustChangePassword: false,
      schoolId: "practo",
    }));
    delete (data.coordinators[0] as { password?: string }).password;
    data.supervisors = data.supervisors.slice(0, 1).map((s) => ({
      ...s,
      id: "demo-supervisor",
      email: "supervisor@demo.test",
      name: "DEMO Marisol Ventura",
      companyId: demoCompany.id,
      title: "Managing Partner",
      accountStatus: "active",
      mustChangePassword: false,
    }));
    delete (data.supervisors[0] as { password?: string }).password;
    data.students = data.students.slice(0, 1).map((s) => {
      const next: Student = {
        ...s,
        id: "demo-student",
        studentNumber: "2026-0001",
        email: "student@demo.test",
        name: "DEMO Adrian Santos",
        course: "BS Computer Science",
        companyId: demoCompany.id,
        supervisorId: "demo-supervisor",
        requiredHours: 250,
        accountStatus: "active",
        mustChangePassword: false,
        schoolId: "practo",
        startDate: calendarDay(today, -42),
        endDate: calendarDay(today, 14),
      };
      delete (next as { password?: string }).password;
      return next;
    });

    data.placementGroups = [
      {
        id: "demo-group-law",
        name: "Demo Law Office — Practicum Placement",
        companyId: demoCompany.id,
        supervisorIds: ["demo-supervisor"],
        studentIds: ["demo-student"],
        cycle: `${today.slice(0, 4)}-${Number(today.slice(0, 4)) + 1} 1st Semester`,
        createdAt: `${calendarDay(today, -42)}T08:00:00+08:00`,
      },
    ];
    data.sharedProjects = [];
    cs = ["demo-student"];
    educ = [];

    // Attendance: weekday sessions for the past five weeks, 08:30 in and
    // 17:30 out with small deterministic variation, like the sample report.
    const logs: typeof data.timeLogs = [];
    let workDay = 0;
    for (let offset = -35; offset <= -1; offset++) {
      const date = calendarDay(today, offset);
      const weekday = new Date(date + "T12:00:00Z").getUTCDay();
      if (weekday === 0 || weekday === 6) continue;
      workDay++;
      const clockIn = `${date}T08:${String(25 + (workDay % 11)).padStart(2, "0")}:00+08:00`;
      const clockOut = `${date}T17:${String(25 + (workDay % 13)).padStart(2, "0")}:00+08:00`;
      logs.push({
        id: `demo-time-${workDay}`,
        userId: "demo-student",
        role: "student" as const,
        clockInAt: clockIn,
        clockOutAt: clockOut,
        durationMs: Date.parse(clockOut) - Date.parse(clockIn),
        note: "DEMO attendance",
        createdAt: clockIn,
      });
    }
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
          status === "approved" ? "demo-supervisor" : undefined,
        createdAt: `${date}T16:00:00+08:00`,
      };
    };
    data.journals = [
      journalFor(0, "demo-student", -35, "approved", "Indexed the office case folders and built the master client list in the case-management system.", "Consistent folder naming makes retrieval fast when a partner asks for a file."),
      journalFor(1, "demo-student", -28, "approved", "Drafted service-of-document affidavits and verified e-filing receipts for two hearings.", "Court e-filing portals reject filings with mismatched annex labels, so checking twice saves a refile."),
      journalFor(2, "demo-student", -21, "approved", "Summarized deposition transcripts and prepared the exhibit index for the corporate compliance case.", "Summaries are more useful when each point cites the exact transcript page."),
      journalFor(3, "demo-student", -14, "pending", "Assembled the appeal records bundle and cross-checked every annex against the table of contents.", "Missing pagination in a record bundle is the most common reason appeals get remanded for correction."),
      journalFor(4, "demo-student", -7, "draft", "Started the client-meeting minutes template for the corporate services track.", ""),
    ];
    const term = `${Number(today.slice(0, 4))}-${Number(today.slice(0, 4)) + 1}`;
    data.evaluations = [
      {
        id: "demo-evaluation-student",
        studentId: "demo-student",
        supervisorId: "demo-supervisor",
        term,
        sheetId: "sheet-ojt-performance",
        scores: {
          quality: 17,
          quantity: 16,
          dependability: 13,
          attendance: 14,
          cooperation: 9,
          judgment: 7,
          personality: 8,
        },
        comments: "Field training given: case-folder preparation, e-filing walkthroughs and client-intake drafting.",
        qualityOfWork: 4,
        jobKnowledge: 4,
        dependability: 5,
        strengths:
          "Prepared case folders ahead of hearings and followed filing checklists without reminders.",
        weaknesses:
          "Can spend too long perfecting internal drafts before sending them for review.",
        recommendations:
          "Share a working draft earlier so the reviewing attorney can steer the direction.",
        status: "submitted",
        submittedAt: `${calendarDay(today, -10)}T17:00:00+08:00`,
        createdAt: `${calendarDay(today, -10)}T16:00:00+08:00`,
      },
    ];
  }

  // The school row must exist before any SchoolAsset insert (FK); creating
  // it up front makes fresh databases seed demo logos reliably. The final
  // stateJson is written by the transaction below.
  await db.portalSchool.upsert({
    where: { id: "practo" },
    create: {
      id: "practo",
      name: data.schoolIdentity.name,
      stateJson: "{}",
    },
    update: {},
  });

  // Demo school only: report header logos from the reference sample, when
  // the files exist. The report works without them.
  if (!options.fixtures) {
    for (const [kind, rel] of [
      ["header-left", "reference/sample-report/assets/header/header-left-school-crest.jpg"],
      ["header-right", "reference/sample-report/assets/header/header-right-csit.jpg"],
    ] as const) {
      try {
        const bytes = await readFile(join(process.cwd(), rel));
        const meta = await sharp(bytes).metadata();
        if (!["png", "jpeg"].includes(meta.format ?? "")) continue;
        const ext = meta.format === "png" ? "png" : "jpg";
        const storageKey = newObjectKey("practo", "branding", ext);
        await putObject(
          storageKey,
          new Uint8Array(bytes),
          meta.format === "png" ? "image/png" : "image/jpeg",
        );
        const id = `demo-logo-${kind}`;
        await db.schoolAsset.create({
          data: {
            id,
            schoolId: "practo",
            kind,
            name: rel.split("/").pop() ?? kind,
            mime: meta.format === "png" ? "image/png" : "image/jpeg",
            width: meta.width ?? null,
            height: meta.height ?? null,
            size: bytes.length,
            storageKey,
          },
        });
        data.reportFormat = { ...data.reportFormat };
        if (kind === "header-left")
          data.reportFormat.headerLogoLeftAssetId = id;
        else data.reportFormat.headerLogoRightAssetId = id;
      } catch {
        // Reference assets are optional; the report renders without logos.
      }
    }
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
      await tx.portalSchool.upsert({
        where: { id: "practo" },
        update: {
          name: data.schoolIdentity.name,
          stateJson: JSON.stringify(withoutCredentials(data)),
        },
        create: {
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

  // Demo school only: publish the pilot format and assign the report so the
  // student workspace opens with real records to work on.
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
            studentIds: cs,
            dueDate: calendarDay(today, 14),
          },
        );
        // Fictional report content and evidence on the demo student's report.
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
          const files: {
            sectionId: string;
            name: string;
            caption: string;
            bytes: Buffer;
            mime: string;
            ext: string;
          }[] = [];
          if (state) {
            const pictorial = state.content.sections.find(
              (s) => s.template === "pictorial",
            );
            const outputs = state.content.sections.find(
              (s) => s.template === "outputs",
            );
            if (pictorial)
              files.push({
                sectionId: pictorial.id,
                name: "demo-case-workroom.png",
                caption:
                  "DEMO image — the assigned workroom desk during case-folder preparation.",
                bytes: await demoImage("Demo Law Office workroom"),
                mime: "image/png",
                ext: "png",
              });
            if (pictorial)
              files.push({
                sectionId: pictorial.id,
                name: "demo-records-room.png",
                caption:
                  "DEMO image — indexing case folders in the records room.",
                bytes: await demoImage("Records room indexing"),
                mime: "image/png",
                ext: "png",
              });
            if (outputs)
              files.push({
                sectionId: outputs.id,
                name: "demo-exhibit-index.png",
                caption:
                  "DEMO image — exhibit index drafted for the compliance case.",
                bytes: await demoImage("Exhibit index sample output"),
                mime: "image/png",
                ext: "png",
              });
            const fillBody = (template: string, body: string) => {
              const section = state.content.sections.find(
                (s) => s.template === template,
              );
              if (section) section.body = body;
            };
            fillBody(
              "acknowledgments",
              "I thank Demo Law Office, especially Atty. Marisol Ventura, for welcoming me as a practicum student and for reviewing my drafts patiently. I thank my practicum coordinator and my professors for preparing me for office work, and my family for their constant encouragement.",
            );
            fillBody(
              "introduction",
              "This practicum is submitted in partial fulfillment of the requirements for my degree. I completed my office hours at Demo Law Office, where I supported case preparation, records management and client communication under the supervision of the managing partner.",
            );
            fillBody(
              "company",
              "Demo Law Office is a litigation and corporate-services firm in Makati City. It serves small businesses with case preparation, compliance filings and contract review. The office keeps a law library, a records room and a scanner station that support daily legal work.",
            );
          }
          for (const f of files) {
            const storageKey = newObjectKey(
              "practo",
              `report-${reportId}`,
              f.ext,
            );
            await putObject(storageKey, new Uint8Array(f.bytes), f.mime);
            await db.reportAsset.create({
              data: {
                id: crypto.randomUUID(),
                reportId,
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
            for (const f of files) {
              const section = state.content.sections.find(
                (s) => s.id === f.sectionId,
              );
              if (section)
                section.body = `${section.body ? `${section.body}\n\n` : ""}${f.caption} Evidence images are embedded in the exported document automatically.`;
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
