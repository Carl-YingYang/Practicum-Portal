-- Additive, forward-only: one shared self-registration link per school.
-- Existing records are untouched.
CREATE TABLE IF NOT EXISTS "PortalRegistrationLink" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rotatedAt" TIMESTAMP(3),

    CONSTRAINT "PortalRegistrationLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PortalRegistrationLink_schoolId_key" ON "PortalRegistrationLink"("schoolId");
CREATE UNIQUE INDEX IF NOT EXISTS "PortalRegistrationLink_tokenHash_key" ON "PortalRegistrationLink"("tokenHash");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'PortalRegistrationLink_schoolId_fkey'
    ) THEN
        ALTER TABLE "PortalRegistrationLink" ADD CONSTRAINT "PortalRegistrationLink_schoolId_fkey"
            FOREIGN KEY ("schoolId") REFERENCES "PortalSchool"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
