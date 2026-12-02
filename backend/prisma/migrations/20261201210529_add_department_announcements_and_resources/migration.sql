-- CreateEnum
CREATE TYPE "DepartmentResourceType" AS ENUM ('DOCUMENT', 'LINK', 'GUIDE', 'OTHER');

-- CreateTable
CREATE TABLE "DepartmentAnnouncement" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "createdById" TEXT,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DepartmentAnnouncement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DepartmentResource" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "createdById" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "url" TEXT NOT NULL,
    "type" "DepartmentResourceType" NOT NULL DEFAULT 'LINK',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DepartmentResource_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DepartmentAnnouncement_departmentId_createdAt_idx" ON "DepartmentAnnouncement"("departmentId", "createdAt");

-- CreateIndex
CREATE INDEX "DepartmentAnnouncement_createdById_idx" ON "DepartmentAnnouncement"("createdById");

-- CreateIndex
CREATE INDEX "DepartmentResource_departmentId_createdAt_idx" ON "DepartmentResource"("departmentId", "createdAt");

-- CreateIndex
CREATE INDEX "DepartmentResource_createdById_idx" ON "DepartmentResource"("createdById");

-- AddForeignKey
ALTER TABLE "DepartmentAnnouncement" ADD CONSTRAINT "DepartmentAnnouncement_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepartmentAnnouncement" ADD CONSTRAINT "DepartmentAnnouncement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepartmentResource" ADD CONSTRAINT "DepartmentResource_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepartmentResource" ADD CONSTRAINT "DepartmentResource_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
