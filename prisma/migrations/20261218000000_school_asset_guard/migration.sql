-- Guard migration: heals deployments whose physical schema predates the
-- SchoolAsset branding table (observed as Prisma P2021 "public.SchoolAsset
-- does not exist"). Forward-only and idempotent: existing rows are preserved
-- and the baseline history is not rewritten.
CREATE TABLE IF NOT EXISTS "SchoolAsset" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "size" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SchoolAsset_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'SchoolAsset_schoolId_fkey'
    ) THEN
        ALTER TABLE "SchoolAsset" ADD CONSTRAINT "SchoolAsset_schoolId_fkey"
            FOREIGN KEY ("schoolId") REFERENCES "PortalSchool"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS "SchoolAsset_schoolId_kind_idx" ON "SchoolAsset"("schoolId", "kind");
