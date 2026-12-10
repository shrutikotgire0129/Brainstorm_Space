-- Add Design-specific resource categories.
CREATE TYPE "DepartmentResourceCategory" AS ENUM (
    'LOGO',
    'TYPOGRAPHY',
    'COLOR_PALETTE',
    'ICON',
    'TEMPLATE',
    'REFERENCE'
);

-- Existing resources remain uncategorized.
ALTER TABLE "DepartmentResource"
ADD COLUMN "category" "DepartmentResourceCategory";