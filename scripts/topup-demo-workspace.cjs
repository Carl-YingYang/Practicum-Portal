/**
 * BATCH 3.2 — Top up the demo workspace of coordinator1@example.test to
 * 15 students + 3 supervisors with varied hours, journals, form answers and
 * account statuses (including pending and unassigned people).
 *
 * IDEMPOTENT: every added record has a deterministic id ("topup-…"); runs
 * skip what already exists. No other workspace is touched, and nothing is
 * ever deleted or edited — the script only ADDS missing records.
 *
 * Run:  node scripts/topup-demo-workspace.cjs
 */
const { randomUUID, scrypt: nodeScrypt, randomBytes } = require("node:crypto");
const { promisify } = require("node:util");
const scrypt = promisify(nodeScrypt);
const path = require("node:path");
process.chdir(path.join(__dirname, ".."));
const { PrismaClient } = require("@prisma/client");

const COORDINATOR_EMAIL = "coordinator1@example.test";
const TARGET_STUDENTS = 15;
const TARGET_SUPERVISORS = 3;
const TEMP_PASSWORD = "Topup2026";

async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  return `scrypt:${salt}:${((await scrypt(password, salt, 64)) || Buffer.alloc(0)).toString("hex")}`;
}

const day = 86_400_000;
const iso = (offsetDays, hour) => {
  const d = new Date(Date.now() + offsetDays * day);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
};

async function main() {
  const db = new PrismaClient();
  try {
    const account = await db.portalAccount.findUnique({
      where: { email: COORDINATOR_EMAIL },
    });
    if (!account) {
      console.log(
        `No account ${COORDINATOR_EMAIL} found — nothing to do. Run the app seed first.`,
      );
      return;
    }
    const school = await db.portalSchool.findUnique({
      where: { id: account.schoolId },
    });
    if (!school) throw new Error("The demo workspace could not be loaded.");
    const data = JSON.parse(school.stateJson);
    data.companies = Array.isArray(data.companies) ? data.companies : [];
    data.supervisors = Array.isArray(data.supervisors) ? data.supervisors : [];
    data.students = Array.isArray(data.students) ? data.students : [];
    data.journals = Array.isArray(data.journals) ? data.journals : [];
    data.timeLogs = Array.isArray(data.timeLogs) ? data.timeLogs : [];
    data.formDocuments = Array.isArray(data.formDocuments)
      ? data.formDocuments
      : [];
    data.formAssignments = Array.isArray(data.formAssignments)
      ? data.formAssignments
      : [];
    data.formSubmissions = Array.isArray(data.formSubmissions)
      ? data.formSubmissions
      : [];
    const now = new Date().toISOString();
    const added = { supervisors: 0, students: 0, logs: 0, journals: 0, submissions: 0 };

    // --- Company (reused by name+address, never duplicated) ---
    const companyName = "Topup Logistics Corp.";
    const companyAddress = "12 Harbor Road, Sample City, Metro Manila";
    let company = data.companies.find(
      (c) =>
        c.name.trim().toLowerCase() === companyName.toLowerCase() &&
        (c.address ?? "").trim().toLowerCase() === companyAddress.toLowerCase(),
    );
    if (!company) {
      company = {
        id: "topup-company-1",
        name: companyName,
        address: companyAddress,
        addressLine: "12 Harbor Road",
        barangay: "Poblacion",
        city: "Sample City",
        province: "Metro Manila",
        industry: "Logistics",
        createdAt: now,
      };
      data.companies.push(company);
    }

    // --- Supervisors: two active + one pending approval ---
    const supPlan = [
      {
        id: "topup-sup-1",
        name: "Sample Supervisor 2",
        email: "topup-supervisor2@example.test",
        status: "active",
        accountStatus: "active",
      },
      {
        id: "topup-sup-2",
        name: "Sample Supervisor 3",
        email: "topup-supervisor3@example.test",
        status: "active",
        accountStatus: "active",
      },
      {
        id: "topup-sup-3",
        name: "Pending Supervisor (for approval demo)",
        email: "topup-supervisor-pending@example.test",
        status: "active",
        accountStatus: "pending",
      },
    ];
    const supIds = [];
    let supervisorsNeeded = Math.max(
      0,
      TARGET_SUPERVISORS - data.supervisors.length,
    );
    const createdSupPlans = [];
    for (const plan of supPlan) {
      const exists =
        data.supervisors.some((s) => s.id === plan.id) ||
        (await db.portalAccount.findUnique({ where: { email: plan.email } }));
      if (!exists && supervisorsNeeded > 0) {
        supervisorsNeeded--;
        createdSupPlans.push(plan);
        data.supervisors.push({
          id: plan.id,
          name: plan.name,
          email: plan.email,
          companyId: company.id,
          title: "Operations Supervisor",
          department: "Operations",
          capacity: 30,
          phone: "+63 917 555 0" + (100 + added.supervisors),
          status: plan.status,
          accountStatus: plan.accountStatus,
          mustChangePassword: false,
          avatarColor: "#0f766e",
          createdAt: now,
        });
        added.supervisors++;
      }
      if (data.supervisors.some((s2) => s2.id === plan.id))
        supIds.push(plan.id);
    }

    // --- Students: top up to 15 with varied profiles ---
    const studentPlan = [];
    for (let n = 1; n <= TARGET_STUDENTS; n++) {
      const number = `TOPUP-${String(n).padStart(3, "0")}`;
      const email = `topup.student${n}@example.test`;
      studentPlan.push({
        id: `topup-student-${n}`,
        number,
        email,
        name: `Sample Student ${n} (demo)`,
        course: n % 2 === 0 ? "BS Information Technology" : "BS Computer Science",
        section: n % 2 === 0 ? "BSIT 3-2" : "BSCS 3-1",
        supervisorId: n <= 10 ? supIds[n % 2] : n <= 12 ? null : supIds[n % 2],
        status: n === 15 ? "inactive" : "active",
        hoursTotal: [0, 32, 96, 180, 264, 402, 488][n % 7],
      });
    }
    const passwordHash = await hashPassword(TEMP_PASSWORD);
    let studentsNeeded = Math.max(
      0,
      TARGET_STUDENTS - data.students.length,
    );
    const createdStudentPlans = [];
    for (const plan of studentPlan) {
      const exists =
        data.students.some(
          (s) => s.studentNumber === plan.number || s.id === plan.id,
        ) || (await db.portalAccount.findUnique({ where: { email: plan.email } }));
      if (exists || studentsNeeded <= 0) continue;
      studentsNeeded--;
      createdStudentPlans.push(plan);
      const company = plan.supervisorId
        ? data.supervisors.find((s) => s.id === plan.supervisorId)?.companyId ??
          company.id
        : "";
      data.students.push({
        id: plan.id,
        studentNumber: plan.number,
        name: plan.name,
        email: plan.email,
        course: plan.course,
        section: plan.section,
        schoolYear: data.schoolIdentity?.defaultSchoolYear || "2026-2027",
        requiredHours: data.schoolIdentity?.defaultRequiredHours || 500,
        loggedHours: 0,
        companyId: company,
        supervisorId: plan.supervisorId,
        position: plan.supervisorId ? "Intern" : "To be assigned",
        department: "Other",
        startDate: plan.supervisorId ? iso(-60, 8) : null,
        endDate: null,
        workMode: "onsite",
        status: plan.status,
        accountStatus: "active",
        mustChangePassword: true,
        password: TEMP_PASSWORD,
        avatarColor: "#2563eb",
        createdAt: now,
      });
      added.students++;
    }

    // --- Attendance: varied hours per assigned student ---
    const logTargets = createdStudentPlans.filter((p) => p.supervisorId && p.hoursTotal > 0);
    for (const plan of logTargets) {
      const exists = data.timeLogs.some(
        (t) => t.id === `topup-log-${plan.id}-0`,
      );
      if (exists) continue;
      let remaining = plan.hoursTotal;
      let offset = -2;
      let index = 0;
      while (remaining > 0 && index < 60) {
        const hours = Math.min(remaining, 4 + ((index * 3) % 5));
        const inAt = iso(offset, 8);
        const outAt = iso(offset, 8 + hours);
        data.timeLogs.push({
          id: `topup-log-${plan.id}-${index}`,
          userId: plan.id,
          role: "student",
          clockInAt: inAt,
          clockOutAt: outAt,
          durationMs: hours * 3_600_000,
          note: "Demo attendance",
          createdAt: inAt,
        });
        remaining -= hours;
        offset -= 1;
        index++;
        added.logs++;
      }
      // Keep the stored loggedHours consistent with the logs.
      const student = data.students.find((s) => s.id === plan.id);
      if (student) student.loggedHours = plan.hoursTotal;
    }

    // --- Journals: pending (awaiting review), approved, draft mix ---
    for (const plan of [...createdStudentPlans]) {
      const firstId = `topup-journal-${plan.id}-0`;
      if (data.journals.some((j) => j.id === firstId)) continue;
      const student = data.students.find((s) => s.id === plan.id);
      if (!student) continue;
      const statuses =
        plan.status === "inactive"
          ? []
          : plan.supervisorId
            ? ["pending", "approved", "draft"]
            : ["draft"];
      statuses.forEach((status, i) => {
        data.journals.push({
          id: `topup-journal-${plan.id}-${i}`,
          studentId: plan.id,
          cadence: "weekly",
          date: iso(-8 + i * 7, 0).slice(0, 10),
          hours: 8,
          tasks: "Sorted shipments and updated the tracking sheet.",
          learnings: "Learned how the warehouse team prioritizes dispatch.",
          status,
          submittedAt: status === "draft" ? null : iso(-7 + i * 7, 10),
          reviewedAt: status === "approved" ? iso(-6 + i * 7, 12) : null,
          reviewedBy: status === "approved" ? account.profileId : null,
          createdAt: iso(-14 + i * 7, 9),
        });
        added.journals++;
      });
    }

    // --- Forms: one published evaluation form + assignment + answers ---
    let form = data.formDocuments.find((f) => f.id === "topup-form-1");
    if (!form) {
      form = {
        id: "topup-form-1",
        title: "Weekly Intern Evaluation (demo)",
        description: "Filled by the company supervisor each week.",
        category: "evaluation",
        status: "published",
        version: 1,
        blocks: [
          {
            id: "topup-form-1-b1",
            type: "heading",
            text: "Weekly Intern Evaluation",
          },
          {
            id: "topup-form-1-b2",
            type: "fill-in",
            label: "What went well this week?",
            required: true,
          },
          {
            id: "topup-form-1-b3",
            type: "rating-table",
            label: "Performance ratings",
            scaleLabels: ["1", "2", "3", "4", "5"],
            criteria: [
              { id: "topup-crit-1", label: "Punctuality", role: "criterion" },
              { id: "topup-crit-2", label: "Quality of work", role: "criterion" },
              { id: "topup-crit-3", label: "Teamwork", role: "criterion" },
            ],
            required: true,
          },
          { id: "topup-form-1-b4", type: "signature" },
        ],
        createdAt: now,
        updatedAt: now,
      };
      data.formDocuments.push(form);
    }
    if (!data.formAssignments.some((a) => a.id === "topup-assignment-1")) {
      data.formAssignments.push({
        id: "topup-assignment-1",
        formId: form.id,
        target: "all_supervisors",
        dueDate: iso(7, 0).slice(0, 10),
        createdAt: now,
      });
    }
    // Supervisor answers: submitted / approved / missing on purpose.
    for (const plan of createdStudentPlans) {
      const subId = `topup-submission-${plan.id}`;
      if (data.formSubmissions.some((f) => f.id === subId)) continue;
      if (!plan.supervisorId || plan.status !== "active") continue;
      const status = plan.hoursTotal > 200 ? "approved" : "submitted";
      data.formSubmissions.push({
        id: subId,
        formId: form.id,
        userId: plan.supervisorId,
        assignmentId: "topup-assignment-1",
        targetStudentId: plan.id,
        status,
        values: {
          "topup-form-1-b2":
            "Completed the weekly targets and asked good questions.",
          "topup-form-1-b3": {
            "topup-crit-1": 4,
            "topup-crit-2": 5,
            "topup-crit-3": 4,
          },
        },
        submittedAt: iso(-3, 15),
        reviewedAt: status === "approved" ? iso(-1, 11) : null,
        createdAt: iso(-3, 15),
      });
      added.submissions++;
    }

    // --- Persist the state (only additions) ---
    await db.portalSchool.update({
      where: { id: school.id },
      data: {
        stateJson: JSON.stringify({
          ...data,
          students: data.students.map((s) => {
            const { password, ...rest } = s;
            return rest;
          }),
        }),
      },
    });

    // --- Account rows so the new people can actually sign in ---
    const newAccounts = [];
    for (const plan of createdSupPlans) {
      const exists = await db.portalAccount.findUnique({
        where: { email: plan.email },
      });
      if (!exists)
        newAccounts.push({
          id: `acct-${plan.id}`,
          profileId: plan.id,
          schoolId: school.id,
          role: "supervisor",
          email: plan.email,
          passwordHash: await hashPassword(TEMP_PASSWORD),
          status: plan.accountStatus,
          mustChangePassword: false,
          isDemo: true,
        });
    }
    for (const plan of createdStudentPlans) {
      const exists = await db.portalAccount.findUnique({
        where: { email: plan.email },
      });
      if (!exists)
        newAccounts.push({
          id: `acct-${plan.id}`,
          profileId: plan.id,
          schoolId: school.id,
          role: "student",
          email: plan.email,
          passwordHash,
          status: "active",
          mustChangePassword: true,
          isDemo: true,
        });
    }
    for (const row of newAccounts) {
      try {
        await db.portalAccount.create({ data: row });
      } catch {
        // Simultaneous runs / pre-existing row — the email unique index
        // decides; nothing is overwritten.
      }
    }

    console.log(
      `Top-up complete for ${COORDINATOR_EMAIL}: +${added.supervisors} supervisors, +${added.students} students, +${added.logs} attendance rows, +${added.journals} journals, +${added.submissions} form answers. Totals: ${data.students.length} students, ${data.supervisors.length} supervisors. Temp password: ${TEMP_PASSWORD}`,
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
