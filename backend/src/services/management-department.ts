import { prisma } from "../lib/prisma";
import { MANAGEMENT_ORGANIZATION_SLUG } from "./management-access";

export async function getDepartmentWorkspace(departmentId: string) {
  const department = await prisma.department.findFirst({
    where: {
      id: departmentId,
      organization: {
        slug: MANAGEMENT_ORGANIZATION_SLUG,
      },
    },
    select: {
      id: true,
      name: true,
      slug: true,
      organizationId: true,
      organization: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
    },
  });

  if (!department) {
    return null;
  }

  const memberships = await prisma.departmentMembership.findMany({
    where: {
      departmentId: department.id,
      status: "ACTIVE",
      organizationMembership: {
        organizationId: department.organizationId,
        status: "ACTIVE",
        user: {
          status: "ACTIVE",
        },
      },
    },
    select: {
      role: true,
      organizationMembership: {
        select: {
          user: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },
    },
    orderBy: {
      organizationMembership: {
        user: {
          name: "asc",
        },
      },
    },
  });

  const members = memberships.map((membership) => ({
    id: membership.organizationMembership.user.id,
    name: membership.organizationMembership.user.name,
    role: membership.role,
  }));

  return {
    id: department.id,
    name: department.name,
    slug: department.slug,
    organization: department.organization,
    members,
    memberCount: members.length,
  };
}
