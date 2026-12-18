// Creates the school row (if missing) and ONE coordinator account (if the
// email is new). Never overwrites or resets existing records. Run via
// `npm run db:bootstrap`.
const { randomUUID, randomBytes } = require("node:crypto");
require("@next/env").loadEnvConfig(process.cwd());
const { load } = require("./load-ts.cjs");

// Validates DATABASE_URL and friends, naming missing variables only.
load("src/server/env.ts").serverEnv();
const { db } = load("src/server/database.ts");
const { hashPassword } = load("src/server/security.ts");
const { createPortalStore } = load("src/domain/portal/engine.ts");
const { snapshot, withoutCredentials } = load("src/domain/portal/snapshot.ts");

const email = (process.env.BOOTSTRAP_COORDINATOR_EMAIL ?? "").trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error(
    "db:bootstrap: set BOOTSTRAP_COORDINATOR_EMAIL to the coordinator's email address.",
  );
  process.exit(1);
}
const name = process.env.BOOTSTRAP_COORDINATOR_NAME?.trim() || "Practicum Coordinator";
const schoolName = process.env.BOOTSTRAP_SCHOOL_NAME?.trim() || "My School";
const providedPassword = process.env.BOOTSTRAP_COORDINATOR_PASSWORD?.trim();

function temporaryPassword() {
  // 8+ characters with a capital letter and a number, matching the change rules.
  return `Practicum-${randomBytes(6).toString("hex")}`;
}

async function main() {
  const existingAccount = await db.portalAccount.findUnique({
    where: { email },
  });
  const school = await db.portalSchool.findUnique({ where: { id: "practo" } });
  if (existingAccount && (!school || existingAccount.schoolId !== school.id)) {
    console.error(
      "db:bootstrap: another school already uses this email address.",
    );
    process.exit(1);
  }
  if (existingAccount && school) {
    const data = JSON.parse(school.stateJson);
    if (
      !data.coordinators.some((c) => c.email?.trim().toLowerCase() === email)
    ) {
      console.error(
        "db:bootstrap: an account with this email exists outside the school aggregate; ask the database administrator to reconcile records.",
      );
      process.exit(1);
    }
    console.log(`Coordinator ${email} already exists.`);
    return;
  }

  const password = providedPassword || temporaryPassword();
  const mustChangePassword = !providedPassword;
  const profileId = randomUUID();
  const now = new Date().toISOString();

  let data;
  if (school) {
    data = JSON.parse(school.stateJson);
    if (
      data.coordinators.some((c) => c.email?.trim().toLowerCase() === email)
    ) {
      console.log(`Coordinator ${email} already exists.`);
      return;
    }
  } else {
    // Clean aggregate with every collection the engine expects present.
    data = snapshot(createPortalStore().getState());
    for (const key of [
      "students",
      "supervisors",
      "coordinators",
      "companies",
      "evaluations",
      "journals",
      "timeLogs",
      "activity",
      "formDocuments",
      "formAssignments",
      "formSubmissions",
      "placementGroups",
      "sharedProjects",
    ])
      data[key] = [];
    data.schools = [
      {
        id: "practo",
        name: schoolName,
        shortName: schoolName
          .split(/\s+/)
          .map((part) => part[0])
          .join("")
          .toUpperCase()
          .slice(0, 4),
        isDefault: true,
      },
    ];
    data.schoolIdentity = { ...data.schoolIdentity, name: schoolName };
  }

  data.coordinators.push({
    id: profileId,
    name,
    email,
    title: "Practicum Coordinator",
    department: "Practicum Office",
    status: "active",
    avatarColor: "#1e40af",
    schoolId: "practo",
    idNumber: `COORD-${String(data.coordinators.length).padStart(3, "0")}`,
    accountStatus: "active",
    mustChangePassword,
    password,
    createdAt: now,
  });
  data.schoolIdentity = { ...data.schoolIdentity, name: data.schoolIdentity.name || schoolName };
  // Prepare expensive operations before opening the transaction.
  const schoolStateJson = JSON.stringify(withoutCredentials(data));
  const passwordHash = await hashPassword(password);

  await db.$transaction(async (tx) => {
    if (school) {
      await tx.portalSchool.update({
        where: { id: school.id, revision: school.revision },
        data: {
          stateJson: schoolStateJson,
          revision: { increment: 1 },
        },
      });
    } else {
      await tx.portalSchool.create({
        data: {
          id: "practo",
          name: schoolName,
          stateJson: schoolStateJson,
        },
      });
    }
    await tx.portalAccount.create({
      data: {
        id: `u-coord-${profileId}`,
        schoolId: "practo",
        profileId,
        role: "coordinator",
        email,
        passwordHash: passwordHash,
        status: "active",
        mustChangePassword,
      },
    });
  });
  console.log(`Coordinator ${email} created.`);
  if (!providedPassword)
    console.log(
      `Temporary password (shown once; a change is required at first login): ${password}`,
    );
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
