-- One pending link request per student. Without this, two quick clicks or
-- two tabs could create two pending requests (the pre-insert check raced).
-- Superseded duplicates are closed as 'cancelled' — nothing is deleted, and
-- a stale pending request never blocks the student again.
UPDATE "PortalLinkRequest"
SET "status" = 'cancelled',
    "decidedAt" = COALESCE("decidedAt", NOW())
WHERE "status" = 'pending'
  AND "id" IN (
    SELECT "id" FROM (
      SELECT "id",
             ROW_NUMBER() OVER (
               PARTITION BY "studentId"
               ORDER BY "createdAt" ASC, "id" ASC
             ) AS rn
      FROM "PortalLinkRequest"
      WHERE "status" = 'pending'
    ) duplicates
    WHERE duplicates.rn > 1
  );

CREATE UNIQUE INDEX IF NOT EXISTS "PortalLinkRequest_one_pending_per_student"
  ON "PortalLinkRequest"("studentId")
  WHERE "status" = 'pending';
