-- Additive, forward-only: Phase B account/linking + Phase C simple forms.
-- Existing tables and data are untouched.

-- Short school join code shown next to the registration link.
ALTER TABLE "PortalSchool" ADD COLUMN IF NOT EXISTS "joinCode" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "PortalSchool_joinCode_key" ON "PortalSchool"("joinCode");

-- Coordinator-issued single-use password reset links (no email service).
CREATE TABLE IF NOT EXISTS "PortalPasswordReset" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PortalPasswordReset_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PortalPasswordReset_tokenHash_key" ON "PortalPasswordReset"("tokenHash");

-- Each approved supervisor gets a personal join code students can enter.
CREATE TABLE IF NOT EXISTS "PortalSupervisorCode" (
    "supervisorId" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "rotatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PortalSupervisorCode_pkey" PRIMARY KEY ("supervisorId")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PortalSupervisorCode_code_key" ON "PortalSupervisorCode"("code");

-- A student asks to join a supervisor; the supervisor accepts or declines.
CREATE TABLE IF NOT EXISTS "PortalLinkRequest" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "supervisorId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "PortalLinkRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "PortalLinkRequest_supervisorId_status_idx" ON "PortalLinkRequest"("supervisorId", "status");
CREATE INDEX IF NOT EXISTS "PortalLinkRequest_studentId_idx" ON "PortalLinkRequest"("studentId");

-- Phase C: simple uploaded forms (coordinator or supervisor) in private storage.
CREATE TABLE IF NOT EXISTS "PortalFormFile" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "instructions" TEXT NOT NULL DEFAULT '',
    "audience" TEXT NOT NULL,
    "section" TEXT,
    "needsReturn" BOOLEAN NOT NULL DEFAULT false,
    "sharedBySupervisorId" TEXT,
    "storageKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PortalFormFile_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "PortalFormFile_schoolId_idx" ON "PortalFormFile"("schoolId", "archived");

-- Who received a form (students and/or supervisors).
CREATE TABLE IF NOT EXISTS "PortalFormRecipient" (
    "id" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,

    CONSTRAINT "PortalFormRecipient_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "PortalFormRecipient_fileId_idx" ON "PortalFormRecipient"("fileId");
CREATE INDEX IF NOT EXISTS "PortalFormRecipient_userId_idx" ON "PortalFormRecipient"("userId");

-- The filled file uploaded back when a return is required.
CREATE TABLE IF NOT EXISTS "PortalFormReturn" (
    "id" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PortalFormReturn_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "PortalFormReturn_fileId_idx" ON "PortalFormReturn"("fileId");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'PortalPasswordReset_schoolId_fkey'
    ) THEN
        ALTER TABLE "PortalPasswordReset" ADD CONSTRAINT "PortalPasswordReset_schoolId_fkey"
            FOREIGN KEY ("schoolId") REFERENCES "PortalSchool"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'PortalSupervisorCode_schoolId_fkey'
    ) THEN
        ALTER TABLE "PortalSupervisorCode" ADD CONSTRAINT "PortalSupervisorCode_schoolId_fkey"
            FOREIGN KEY ("schoolId") REFERENCES "PortalSchool"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'PortalSupervisorCode_supervisorId_fkey'
    ) THEN
        ALTER TABLE "PortalSupervisorCode" ADD CONSTRAINT "PortalSupervisorCode_supervisorId_fkey"
            FOREIGN KEY ("supervisorId") REFERENCES "PortalAccount"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'PortalLinkRequest_schoolId_fkey'
    ) THEN
        ALTER TABLE "PortalLinkRequest" ADD CONSTRAINT "PortalLinkRequest_schoolId_fkey"
            FOREIGN KEY ("schoolId") REFERENCES "PortalSchool"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'PortalFormFile_schoolId_fkey'
    ) THEN
        ALTER TABLE "PortalFormFile" ADD CONSTRAINT "PortalFormFile_schoolId_fkey"
            FOREIGN KEY ("schoolId") REFERENCES "PortalSchool"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'PortalFormRecipient_fileId_fkey'
    ) THEN
        ALTER TABLE "PortalFormRecipient" ADD CONSTRAINT "PortalFormRecipient_fileId_fkey"
            FOREIGN KEY ("fileId") REFERENCES "PortalFormFile"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'PortalFormReturn_fileId_fkey'
    ) THEN
        ALTER TABLE "PortalFormReturn" ADD CONSTRAINT "PortalFormReturn_fileId_fkey"
            FOREIGN KEY ("fileId") REFERENCES "PortalFormFile"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
