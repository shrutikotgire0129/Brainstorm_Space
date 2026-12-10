-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "ContentEntryStatus" AS ENUM ('IDEA', 'DRAFT', 'IN_REVIEW', 'SCHEDULED', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "LeadStatus" AS ENUM ('NEW', 'CONTACTED', 'QUALIFIED', 'CONVERTED', 'LOST');

-- CreateTable
CREATE TABLE "DepartmentCampaign" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "createdById" TEXT,
    "name" TEXT NOT NULL,
    "objective" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DepartmentCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DepartmentContentEntry" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "createdById" TEXT,
    "title" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "plannedDate" TIMESTAMP(3),
    "status" "ContentEntryStatus" NOT NULL DEFAULT 'IDEA',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DepartmentContentEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DepartmentLead" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "createdById" TEXT,
    "contactName" TEXT NOT NULL,
    "email" TEXT,
    "company" TEXT,
    "source" TEXT NOT NULL,
    "status" "LeadStatus" NOT NULL DEFAULT 'NEW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DepartmentLead_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DepartmentCampaign_departmentId_status_idx" ON "DepartmentCampaign"("departmentId", "status");

-- CreateIndex
CREATE INDEX "DepartmentCampaign_departmentId_startDate_idx" ON "DepartmentCampaign"("departmentId", "startDate");

-- CreateIndex
CREATE INDEX "DepartmentCampaign_createdById_idx" ON "DepartmentCampaign"("createdById");

-- CreateIndex
CREATE INDEX "DepartmentContentEntry_departmentId_status_idx" ON "DepartmentContentEntry"("departmentId", "status");

-- CreateIndex
CREATE INDEX "DepartmentContentEntry_departmentId_plannedDate_idx" ON "DepartmentContentEntry"("departmentId", "plannedDate");

-- CreateIndex
CREATE INDEX "DepartmentContentEntry_createdById_idx" ON "DepartmentContentEntry"("createdById");

-- CreateIndex
CREATE INDEX "DepartmentLead_departmentId_status_idx" ON "DepartmentLead"("departmentId", "status");

-- CreateIndex
CREATE INDEX "DepartmentLead_departmentId_createdAt_idx" ON "DepartmentLead"("departmentId", "createdAt");

-- CreateIndex
CREATE INDEX "DepartmentLead_createdById_idx" ON "DepartmentLead"("createdById");

-- AddForeignKey
ALTER TABLE "DepartmentCampaign" ADD CONSTRAINT "DepartmentCampaign_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepartmentCampaign" ADD CONSTRAINT "DepartmentCampaign_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepartmentContentEntry" ADD CONSTRAINT "DepartmentContentEntry_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepartmentContentEntry" ADD CONSTRAINT "DepartmentContentEntry_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepartmentLead" ADD CONSTRAINT "DepartmentLead_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepartmentLead" ADD CONSTRAINT "DepartmentLead_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
