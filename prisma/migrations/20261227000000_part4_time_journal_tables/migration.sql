-- PART 4 (additive): time logs and journals move to their own indexed tables.
-- The school aggregate JSON keeps its historical copies; nothing is deleted.
CREATE TABLE IF NOT EXISTS "PortalTimeLogRow" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "clockInAt" TEXT NOT NULL,
    "clockOutAt" TEXT,
    "durationMs" INTEGER,
    "note" TEXT,
    "createdAt" TEXT NOT NULL,
    "correctionsJson" TEXT NOT NULL DEFAULT '[]',

    CONSTRAINT "PortalTimeLogRow_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "PortalTimeLogRow_schoolId_userId_idx" ON "PortalTimeLogRow"("schoolId", "userId");
CREATE INDEX IF NOT EXISTS "PortalTimeLogRow_schoolId_clockInAt_idx" ON "PortalTimeLogRow"("schoolId", "clockInAt");

CREATE TABLE IF NOT EXISTS "PortalJournalRow" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "cadence" TEXT,
    "date" TEXT NOT NULL,
    "hours" DOUBLE PRECISION NOT NULL,
    "tasks" TEXT NOT NULL,
    "learnings" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "rejectionReason" TEXT,
    "reviewedBy" TEXT,
    "submittedAt" TEXT,
    "reviewedAt" TEXT,
    "createdAt" TEXT NOT NULL,
    "docUrl" TEXT,

    CONSTRAINT "PortalJournalRow_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "PortalJournalRow_schoolId_studentId_idx" ON "PortalJournalRow"("schoolId", "studentId");
CREATE INDEX IF NOT EXISTS "PortalJournalRow_schoolId_status_idx" ON "PortalJournalRow"("schoolId", "status");
