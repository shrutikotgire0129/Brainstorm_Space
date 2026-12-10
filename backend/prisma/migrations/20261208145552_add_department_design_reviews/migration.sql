-- CreateEnum
CREATE TYPE "DepartmentDesignReviewStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'COMPLETED');

-- CreateTable
CREATE TABLE "DepartmentDesignReview" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "createdById" TEXT,
    "title" TEXT NOT NULL,
    "designUrl" TEXT NOT NULL,
    "status" "DepartmentDesignReviewStatus" NOT NULL DEFAULT 'DRAFT',
    "findings" TEXT NOT NULL DEFAULT '',
    "recommendations" TEXT NOT NULL DEFAULT '',
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DepartmentDesignReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DepartmentDesignReview_departmentId_createdAt_idx" ON "DepartmentDesignReview"("departmentId", "createdAt");

-- CreateIndex
CREATE INDEX "DepartmentDesignReview_departmentId_status_idx" ON "DepartmentDesignReview"("departmentId", "status");

-- CreateIndex
CREATE INDEX "DepartmentDesignReview_createdById_idx" ON "DepartmentDesignReview"("createdById");

-- AddForeignKey
ALTER TABLE "DepartmentDesignReview" ADD CONSTRAINT "DepartmentDesignReview_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepartmentDesignReview" ADD CONSTRAINT "DepartmentDesignReview_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
