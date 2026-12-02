import { prisma } from "../lib/prisma";

export const MANAGEMENT_ORGANIZATION_SLUG = "brainstorm-space";

export type ManagementDepartmentAccess = {
  membershipId: string;
  departmentId: string;
  departmentName: string;
  departmentSlug: string;
  role: "HEAD" | "MEMBER";
};

export type ManagementAccess = {
  organizationMembershipId: string;
  organization: {
    id: string;
    name: string;
    slug: string;
  };
  departments: ManagementDepartmentAccess[];
};

/**
 * Resolves a user's active organization and department memberships.
 *
 * Platform-admin roles are deliberately not considered here.
 * Department memberships are restricted to the same organization.
 */
export async function getManagementAccess(
  userId: string,
  organizationSlug = MANAGEMENT_ORGANIZATION_SLUG,
): Promise<ManagementAccess | null> {
  const membership = await prisma.organizationMembership.findFirst({
    where: {
      userId,
      status: "ACTIVE",
      organization: {
        slug: organizationSlug,
      },
    },
    select: {
      id: true,
      organization: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
      departments: {
        where: {
          status: "ACTIVE",
          department: {
            organization: {
              slug: organizationSlug,
            },
          },
        },
        select: {
          id: true,
          role: true,
          department: {
            select: {
              id: true,
              name: true,
              slug: true,
            },
          },
        },
        orderBy: {
          department: {
            name: "asc",
          },
        },
      },
    },
  });

  if (!membership) {
    return null;
  }

  return {
    organizationMembershipId: membership.id,
    organization: membership.organization,
    departments: membership.departments.map((departmentMembership) => ({
      membershipId: departmentMembership.id,
      departmentId: departmentMembership.department.id,
      departmentName: departmentMembership.department.name,
      departmentSlug: departmentMembership.department.slug,
      role: departmentMembership.role,
    })),
  };
}

/**
 * Resolves access to one specific department.
 * Returns null when the user has no active membership.
 */
export async function getDepartmentAccess(
  userId: string,
  departmentSlug: string,
  organizationSlug = MANAGEMENT_ORGANIZATION_SLUG,
): Promise<ManagementDepartmentAccess | null> {
  const managementAccess = await getManagementAccess(userId, organizationSlug);

  if (!managementAccess) {
    return null;
  }

  return (
    managementAccess.departments.find(
      (department) => department.departmentSlug === departmentSlug,
    ) ?? null
  );
}

/**
 * Checks whether the user is an active HEAD of a department.
 */
export async function isDepartmentHead(
  userId: string,
  departmentSlug: string,
  organizationSlug = MANAGEMENT_ORGANIZATION_SLUG,
): Promise<boolean> {
  const departmentAccess = await getDepartmentAccess(
    userId,
    departmentSlug,
    organizationSlug,
  );

  return departmentAccess?.role === "HEAD";
}
