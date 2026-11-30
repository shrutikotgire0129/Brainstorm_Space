import { Router } from "express";
import { z } from "zod";
import { Prisma } from "../generated/prisma/client";
import { prisma } from "../lib/prisma";
import {
  getAdminPermissions,
  requireAdminSession,
  requirePermission,
} from "../middleware/admin-auth";
import { requireAuthProxy } from "../middleware/auth-proxy";
import adminRoomsRouter from "./admin-rooms.routes";
import { createAdminAuditLog } from "../services/admin-audit";

const router = Router();

const roleSchema = z.enum(["USER", "SUPER_ADMIN", "OPS_ADMIN", "PEOPLE_ADMIN"]);

const statusSchema = z.enum(["ACTIVE", "SUSPENDED"]);

const userListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  search: z.string().trim().max(100).default(""),
  role: roleSchema.optional(),
  status: statusSchema.optional(),
});

const roleUpdateSchema = z.object({
  role: roleSchema,
});

const statusUpdateSchema = z.object({
  status: statusSchema,
});

const auditActionSchema = z.enum([
  "USER_ROLE_UPDATED",
  "USER_SUSPENDED",
  "USER_REACTIVATED",
  "ROOM_ACCESS_REVOKED",
  "ROOM_DELETED",
]);

const auditTargetTypeSchema = z.enum(["USER", "ROOM", "SYSTEM"]);

const auditListSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    search: z.string().trim().max(100).default(""),
    action: auditActionSchema.optional(),
    targetType: auditTargetTypeSchema.optional(),
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
  })
  .refine(
    (filters) =>
      !filters.from ||
      !filters.to ||
      new Date(filters.from) <= new Date(filters.to),
    {
      message: "The start date must not be later than the end date.",
      path: ["from"],
    },
  );

const userSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

router.use(requireAuthProxy);
router.use(requireAdminSession);

router.get("/me", (req, res) => {
  const user = req.adminUser;

  if (!user) {
    return res.status(401).json({
      success: false,
      message: "Authentication required.",
    });
  }

  return res.status(200).json({
    success: true,
    data: {
      user,
      permissions: getAdminPermissions(user.role),
    },
  });
});

router.get(
  "/dashboard",
  requirePermission("dashboard:read"),
  async (_req, res) => {
    try {
      const now = new Date();
      const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

      const [
        totalUsers,
        newUsers,
        totalAdministrators,
        totalRooms,
        newRooms,
        activeSessions,
        roleGroups,
        recentRegistrations,
      ] = await Promise.all([
        prisma.user.count(),

        prisma.user.count({
          where: {
            createdAt: {
              gte: sevenDaysAgo,
            },
          },
        }),

        prisma.user.count({
          where: {
            role: {
              in: ["SUPER_ADMIN", "OPS_ADMIN", "PEOPLE_ADMIN"],
            },
          },
        }),

        prisma.room.count(),

        prisma.room.count({
          where: {
            createdAt: {
              gte: sevenDaysAgo,
            },
          },
        }),

        prisma.userSession.count({
          where: {
            revokedAt: null,
            expiresAt: {
              gt: now,
            },
            user: {
              status: "ACTIVE",
            },
          },
        }),

        prisma.user.groupBy({
          by: ["role"],
          _count: {
            _all: true,
          },
        }),

        prisma.user.findMany({
          orderBy: {
            createdAt: "desc",
          },
          take: 5,
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            createdAt: true,
          },
        }),
      ]);

      return res.status(200).json({
        success: true,
        data: {
          generatedAt: now.toISOString(),
          periodStart: sevenDaysAgo.toISOString(),
          metrics: {
            totalUsers,
            newUsers,
            totalAdministrators,
            totalRooms,
            newRooms,
            activeSessions,
          },
          roleDistribution: roleGroups.map((group) => ({
            role: group.role,
            count: group._count._all,
          })),
          recentRegistrations,
        },
      });
    } catch (error) {
      console.error("Admin dashboard metrics error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to retrieve dashboard metrics.",
      });
    }
  },
);

router.get("/users", requirePermission("users:read"), async (req, res) => {
  try {
    const parsed = userListSchema.safeParse(req.query);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid user filters.",
        errors: parsed.error.flatten(),
      });
    }

    const { page, limit, search, role, status } = parsed.data;

    const where: Prisma.UserWhereInput = {
      ...(role ? { role } : {}),
      ...(status ? { status } : {}),
      ...(search
        ? {
            OR: [
              {
                name: {
                  contains: search,
                  mode: "insensitive",
                },
              },
              {
                email: {
                  contains: search,
                  mode: "insensitive",
                },
              },
            ],
          }
        : {}),
    };

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: userSelect,
        orderBy: {
          createdAt: "desc",
        },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.user.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        users,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error("Admin user list error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve users.",
    });
  }
});

router.get(
  "/users/:userId",
  requirePermission("users:read"),
  async (req, res) => {
    try {
      const userId = z.string().min(1).max(64).safeParse(req.params.userId);

      if (!userId.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid user ID.",
        });
      }

      const user = await prisma.user.findUnique({
        where: {
          id: userId.data,
        },
        select: {
          ...userSelect,
          _count: {
            select: {
              sessions: true,
            },
          },
          sessions: {
            orderBy: {
              createdAt: "desc",
            },
            take: 10,
            select: {
              id: true,
              createdAt: true,
              expiresAt: true,
              lastSeenAt: true,
              revokedAt: true,
            },
          },
        },
      });

      if (!user) {
        return res.status(404).json({
          success: false,
          message: "User not found.",
        });
      }

      return res.status(200).json({
        success: true,
        data: {
          ...user,
          sessionCount: user._count.sessions,
          _count: undefined,
        },
      });
    } catch (error) {
      console.error("Admin user detail error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to retrieve user details.",
      });
    }
  },
);

router.patch(
  "/users/:userId/role",
  requirePermission("users:manage"),
  async (req, res) => {
    try {
      const actor = req.adminUser;
      const userId = z.string().min(1).max(64).safeParse(req.params.userId);
      const body = roleUpdateSchema.safeParse(req.body);

      if (!actor) {
        return res.status(401).json({
          success: false,
          message: "Authentication required.",
        });
      }

      if (!userId.success || !body.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid role update request.",
          errors: body.success ? undefined : body.error.flatten(),
        });
      }

      if (actor.id === userId.data) {
        return res.status(403).json({
          success: false,
          message: "You cannot change your own administrator role.",
        });
      }

      const updatedUser = await prisma.$transaction(
        async (transaction) => {
          const target = await transaction.user.findUnique({
            where: { id: userId.data },
            select: {
              id: true,
              role: true,
              status: true,
            },
          });

          if (!target) {
            return null;
          }

          const nextRole = body.data.role;
          const actorIsSuperAdmin = actor.role === "SUPER_ADMIN";
          const targetIsSuperAdmin = target.role === "SUPER_ADMIN";

          if (
            (nextRole === "SUPER_ADMIN" || targetIsSuperAdmin) &&
            !actorIsSuperAdmin
          ) {
            throw new Error("SUPER_ADMIN_ROLE_RESTRICTED");
          }

          if (
            targetIsSuperAdmin &&
            target.status === "ACTIVE" &&
            nextRole !== "SUPER_ADMIN"
          ) {
            const activeSuperAdmins = await transaction.user.count({
              where: {
                role: "SUPER_ADMIN",
                status: "ACTIVE",
              },
            });

            if (activeSuperAdmins <= 1) {
              throw new Error("LAST_ACTIVE_SUPER_ADMIN");
            }
          }

          const updated = await transaction.user.update({
            where: { id: target.id },
            data: { role: nextRole },
            select: userSelect,
          });

          if (target.role !== nextRole) {
            await createAdminAuditLog(transaction, actor, {
              action: "USER_ROLE_UPDATED",
              targetType: "USER",
              targetId: target.id,
              targetLabel: target.id,
              metadata: {
                previousRole: target.role,
                newRole: nextRole,
              },
            });
          }

          return updated;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        },
      );

      if (!updatedUser) {
        return res.status(404).json({
          success: false,
          message: "User not found.",
        });
      }

      return res.status(200).json({
        success: true,
        message: "User role updated successfully.",
        data: { user: updatedUser },
      });
    } catch (error) {
      if (error instanceof Error) {
        if (error.message === "SUPER_ADMIN_ROLE_RESTRICTED") {
          return res.status(403).json({
            success: false,
            message: "Only a Super Admin can modify Super Admin roles.",
          });
        }

        if (error.message === "LAST_ACTIVE_SUPER_ADMIN") {
          return res.status(409).json({
            success: false,
            message: "The last active Super Admin cannot be demoted.",
          });
        }
      }

      console.error("Admin user role update error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to update user role.",
      });
    }
  },
);

router.patch(
  "/users/:userId/status",
  requirePermission("users:manage"),
  async (req, res) => {
    try {
      const actor = req.adminUser;
      const userId = z.string().min(1).max(64).safeParse(req.params.userId);
      const body = statusUpdateSchema.safeParse(req.body);

      if (!actor) {
        return res.status(401).json({
          success: false,
          message: "Authentication required.",
        });
      }

      if (!userId.success || !body.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid account status update request.",
          errors: body.success ? undefined : body.error.flatten(),
        });
      }

      if (actor.id === userId.data && body.data.status === "SUSPENDED") {
        return res.status(403).json({
          success: false,
          message: "You cannot suspend your own account.",
        });
      }

      const updatedUser = await prisma.$transaction(
        async (transaction) => {
          const target = await transaction.user.findUnique({
            where: { id: userId.data },
            select: {
              id: true,
              role: true,
              status: true,
            },
          });

          if (!target) {
            return null;
          }

          const actorIsSuperAdmin = actor.role === "SUPER_ADMIN";
          const targetIsSuperAdmin = target.role === "SUPER_ADMIN";
          const nextStatus = body.data.status;

          if (targetIsSuperAdmin && !actorIsSuperAdmin) {
            throw new Error("SUPER_ADMIN_ACCOUNT_RESTRICTED");
          }

          if (
            targetIsSuperAdmin &&
            target.status === "ACTIVE" &&
            nextStatus === "SUSPENDED"
          ) {
            const activeSuperAdmins = await transaction.user.count({
              where: {
                role: "SUPER_ADMIN",
                status: "ACTIVE",
              },
            });

            if (activeSuperAdmins <= 1) {
              throw new Error("LAST_ACTIVE_SUPER_ADMIN");
            }
          }

          const user = await transaction.user.update({
            where: { id: target.id },
            data: { status: nextStatus },
            select: userSelect,
          });

          let revokedSessionsCount = 0;

          if (nextStatus === "SUSPENDED") {
            const revokedSessions = await transaction.userSession.updateMany({
              where: {
                userId: target.id,
                revokedAt: null,
              },
              data: {
                revokedAt: new Date(),
              },
            });

            revokedSessionsCount = revokedSessions.count;
          }

          if (target.status !== nextStatus) {
            await createAdminAuditLog(transaction, actor, {
              action:
                nextStatus === "SUSPENDED"
                  ? "USER_SUSPENDED"
                  : "USER_REACTIVATED",
              targetType: "USER",
              targetId: target.id,
              targetLabel: target.id,
              metadata: {
                previousStatus: target.status,
                newStatus: nextStatus,
                revokedSessionsCount,
              },
            });
          }

          return user;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        },
      );

      if (!updatedUser) {
        return res.status(404).json({
          success: false,
          message: "User not found.",
        });
      }

      return res.status(200).json({
        success: true,
        message:
          body.data.status === "SUSPENDED"
            ? "User account suspended and active sessions revoked."
            : "User account reactivated. The user must sign in again.",
        data: { user: updatedUser },
      });
    } catch (error) {
      if (error instanceof Error) {
        if (error.message === "SUPER_ADMIN_ACCOUNT_RESTRICTED") {
          return res.status(403).json({
            success: false,
            message: "Only a Super Admin can modify a Super Admin account.",
          });
        }

        if (error.message === "LAST_ACTIVE_SUPER_ADMIN") {
          return res.status(409).json({
            success: false,
            message: "The last active Super Admin cannot be suspended.",
          });
        }
      }

      console.error("Admin user status update error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to update account status.",
      });
    }
  },
);

router.get("/audit", requirePermission("audit:read"), async (req, res) => {
  try {
    const parsed = auditListSchema.safeParse(req.query);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid audit log filters.",
        errors: parsed.error.flatten(),
      });
    }

    const { page, limit, search, action, targetType, from, to } = parsed.data;

    const where: Prisma.AdminAuditLogWhereInput = {
      ...(action ? { action } : {}),
      ...(targetType ? { targetType } : {}),
      ...(from || to
        ? {
            createdAt: {
              ...(from ? { gte: new Date(from) } : {}),
              ...(to ? { lte: new Date(to) } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              {
                actorName: {
                  contains: search,
                  mode: "insensitive",
                },
              },
              {
                actorEmail: {
                  contains: search,
                  mode: "insensitive",
                },
              },
              {
                targetLabel: {
                  contains: search,
                  mode: "insensitive",
                },
              },
              {
                targetId: {
                  contains: search,
                  mode: "insensitive",
                },
              },
            ],
          }
        : {}),
    };

    const [logs, total] = await Promise.all([
      prisma.adminAuditLog.findMany({
        where,
        select: {
          id: true,
          actorId: true,
          actorName: true,
          actorEmail: true,
          actorRole: true,
          action: true,
          targetType: true,
          targetId: true,
          targetLabel: true,
          metadata: true,
          createdAt: true,
        },
        orderBy: {
          createdAt: "desc",
        },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.adminAuditLog.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        logs,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error("Admin audit log retrieval error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve audit logs.",
    });
  }
});

router.use("/rooms", adminRoomsRouter);

export default router;
