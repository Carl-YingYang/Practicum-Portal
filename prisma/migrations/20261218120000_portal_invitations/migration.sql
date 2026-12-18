-- Additive, forward-only: coordinator-issued single-use account activation
-- invitations. Existing records are untouched.
CREATE TABLE IF NOT EXISTS "PortalInvitation" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "profileId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PortalInvitation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PortalInvitation_tokenHash_key" ON "PortalInvitation"("tokenHash");
CREATE INDEX IF NOT EXISTS "PortalInvitation_schoolId_idx" ON "PortalInvitation"("schoolId");
CREATE INDEX IF NOT EXISTS "PortalInvitation_email_idx" ON "PortalInvitation"("email");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'PortalInvitation_schoolId_fkey'
    ) THEN
        ALTER TABLE "PortalInvitation" ADD CONSTRAINT "PortalInvitation_schoolId_fkey"
            FOREIGN KEY ("schoolId") REFERENCES "PortalSchool"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
