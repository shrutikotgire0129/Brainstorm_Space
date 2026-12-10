import { Router, type RequestHandler } from "express";
import { prisma } from "../lib/prisma";
import { requireRequestedDepartmentMembership } from "../middleware/management-auth";

const router = Router({ mergeParams: true });

const requirePeopleDepartment: RequestHandler = (req, res, next) => {
  if (req.managementDepartment?.departmentSlug !== "people") {
    res.status(403).json({
      success: false,
      error: "This endpoint is only available to the People department.",
    });
    return;
  }

  next();
};

// Both People HEAD and MEMBER can read the organization directory.
// All queries are scoped to the authenticated user's organization.

router.get("/people-overview", requireRequestedDepartmentMembership, requirePeopleDepartment, async (req, res) => {
  const organization = req.managementAccess?.organization;

  if (!organization?.id) {
    res.status(403).json({
      success: false,
      error: "Active organization access is required.",
    });
    return;
  }

  const organizationId = organization.id;

  const [departments, memberships] = await Promise.all([
    prisma.department.findMany({
      where: {
        organizationId,
      },
      select: {
        id: true,
        name: true,
        slug: true,
      },
      orderBy: {
        name: "asc",
      },
    }),

    prisma.organizationMembership.findMany({
      where: {
        organizationId,
      },
      select: {
        id: true,
        status: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            status: true,
            createdAt: true,
          },
        },
        departments: {
          where: {
            department: {
              is: {
                organizationId,
              },
            },
          },
          select: {
            role: true,
            status: true,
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
      orderBy: {
        createdAt: "desc",
      },
    }),
  ]);

  const activeMembers = memberships.filter(
    (membership) => membership.status === "ACTIVE",
  ).length;

  const inactiveMembers = memberships.filter(
    (membership) => membership.status === "INACTIVE",
  ).length;

  const activeAccounts = memberships.filter(
    (membership) => membership.user.status === "ACTIVE",
  ).length;

  const suspendedAccounts = memberships.filter(
    (membership) => membership.user.status === "SUSPENDED",
  ).length;

  const departmentDistribution = departments.map((department) => {
    const departmentMemberships = memberships.flatMap((membership) =>
      membership.departments
        .filter((entry) => entry.department.id === department.id)
        .map((entry) => ({
          role: entry.role,
          status: entry.status,
        })),
    );

    return {
      departmentId: department.id,
      departmentName: department.name,
      departmentSlug: department.slug,
      totalMembers: departmentMemberships.length,
      activeMembers: departmentMemberships.filter(
        (entry) => entry.status === "ACTIVE",
      ).length,
      inactiveMembers: departmentMemberships.filter(
        (entry) => entry.status === "INACTIVE",
      ).length,
      heads: departmentMemberships.filter(
        (entry) => entry.role === "HEAD",
      ).length,
      members: departmentMemberships.filter(
        (entry) => entry.role === "MEMBER",
      ).length,
    };
  });

  const directory = memberships.map((membership) => ({
    id: membership.user.id,
    name: membership.user.name,
    email: membership.user.email,
    accountStatus: membership.user.status,
    membershipStatus: membership.status,
    accountCreatedAt: membership.user.createdAt,
    joinedAt: membership.createdAt,
    departments: membership.departments.map((entry) => ({
      id: entry.department.id,
      name: entry.department.name,
      slug: entry.department.slug,
      role: entry.role,
      status: entry.status,
    })),
  }));

  res.status(200).json({
    success: true,
    data: {
      organization: {
        id: organization.id,
        name: organization.name,
      },
      summary: {
        totalMembers: memberships.length,
        activeMembers,
        inactiveMembers,
        activeAccounts,
        suspendedAccounts,
        departmentCount: departments.length,
      },
      departmentDistribution,
      members: directory,
    },
  });
});

export default router;
