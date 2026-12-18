-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "PortalSchool" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "stateJson" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PortalSchool_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchoolAsset" (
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

-- CreateTable
CREATE TABLE "PortalAccount" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "writingPreferencesJson" TEXT NOT NULL DEFAULT '{}',
    "notificationPreferencesJson" TEXT NOT NULL DEFAULT '{}',

    CONSTRAINT "PortalAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PortalSession" (
    "tokenHash" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PortalSession_pkey" PRIMARY KEY ("tokenHash")
);

-- CreateTable
CREATE TABLE "PortalReceipt" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PortalReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PortalLoginAttempt" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "resetAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PortalLoginAttempt_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "PracticumReport" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "stateJson" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PracticumReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportAsset" (
    "contentHash" TEXT,
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "sectionId" TEXT,
    "caption" TEXT NOT NULL DEFAULT '',
    "rotation" INTEGER NOT NULL DEFAULT 0,
    "width" INTEGER,
    "height" INTEGER,
    "size" INTEGER NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "storageKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PracticumTemplate" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "draftJson" TEXT NOT NULL,
    "wordKey" TEXT,
    "wordSize" INTEGER,
    "wordName" TEXT,
    "exampleKey" TEXT,
    "exampleSize" INTEGER,
    "exampleName" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PracticumTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PracticumTemplateVersion" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "schemaJson" TEXT NOT NULL,
    "wordKey" TEXT NOT NULL,
    "wordSize" INTEGER NOT NULL,
    "wordName" TEXT NOT NULL,
    "exampleKey" TEXT,
    "exampleSize" INTEGER,
    "exampleName" TEXT,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PracticumTemplateVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PracticumAssignment" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "dueDate" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PracticumAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SchoolAsset_schoolId_kind_idx" ON "SchoolAsset"("schoolId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "PortalAccount_email_key" ON "PortalAccount"("email");

-- CreateIndex
CREATE INDEX "PortalAccount_schoolId_idx" ON "PortalAccount"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "PortalAccount_schoolId_role_profileId_key" ON "PortalAccount"("schoolId", "role", "profileId");

-- CreateIndex
CREATE INDEX "PortalSession_expiresAt_idx" ON "PortalSession"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "PortalReceipt_accountId_requestId_key" ON "PortalReceipt"("accountId", "requestId");

-- CreateIndex
CREATE INDEX "PracticumReport_schoolId_idx" ON "PracticumReport"("schoolId");

-- CreateIndex
CREATE INDEX "ReportAsset_reportId_idx" ON "ReportAsset"("reportId");

-- CreateIndex
CREATE INDEX "ReportAsset_reportId_contentHash_idx" ON "ReportAsset"("reportId", "contentHash");

-- CreateIndex
CREATE INDEX "PracticumTemplate_schoolId_idx" ON "PracticumTemplate"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "PracticumTemplateVersion_templateId_number_key" ON "PracticumTemplateVersion"("templateId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "PracticumAssignment_reportId_key" ON "PracticumAssignment"("reportId");

-- CreateIndex
CREATE UNIQUE INDEX "PracticumAssignment_versionId_studentId_key" ON "PracticumAssignment"("versionId", "studentId");

-- AddForeignKey
ALTER TABLE "SchoolAsset" ADD CONSTRAINT "SchoolAsset_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "PortalSchool"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PortalAccount" ADD CONSTRAINT "PortalAccount_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "PortalSchool"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PortalSession" ADD CONSTRAINT "PortalSession_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PortalAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PortalReceipt" ADD CONSTRAINT "PortalReceipt_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PortalAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportAsset" ADD CONSTRAINT "ReportAsset_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "PracticumReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticumTemplateVersion" ADD CONSTRAINT "PracticumTemplateVersion_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "PracticumTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticumAssignment" ADD CONSTRAINT "PracticumAssignment_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "PracticumTemplateVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

