import { Router } from "express";
import { z } from "zod";
import { Prisma } from "../generated/prisma/client";
import { prisma } from "../lib/prisma";
import { requirePermission } from "../middleware/admin-auth";
import { createAdminAuditLog } from "../services/admin-audit";

const router = Router();

const roomListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  search: z.string().trim().max(100).default(""),
  sharing: z.enum(["ALL", "CONFIGURED", "NOT_CONFIGURED"]).default("ALL"),
  accessMode: z.enum(["INSTANT", "APPROVAL"]).optional(),
});

router.get("/", requirePermission("rooms:read"), async (req, res) => {
  try {
    const parsed = roomListSchema.safeParse(req.query);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid room listing request.",
        errors: parsed.error.flatten(),
      });
    }

    const { page, limit, search, sharing, accessMode } = parsed.data;

    const where: Prisma.RoomWhereInput = {};

    if (search) {
      where.OR = [
        { id: { contains: search, mode: "insensitive" } },
        { name: { contains: search, mode: "insensitive" } },
      ];
    }

    const shareSettingsFilters: Prisma.RoomWhereInput[] = [];

    if (sharing === "CONFIGURED") {
      shareSettingsFilters.push({
        shareSettings: { isNot: null },
      });
    } else if (sharing === "NOT_CONFIGURED") {
      shareSettingsFilters.push({
        shareSettings: { is: null },
      });
    }

    if (accessMode) {
      shareSettingsFilters.push({
        shareSettings: {
          is: { accessMode },
        },
      });
    }

    if (shareSettingsFilters.length > 0) {
      where.AND = shareSettingsFilters;
    }

    const [rooms, total] = await prisma.$transaction([
      prisma.room.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          name: true,
          revision: true,
          createdAt: true,
          updatedAt: true,
          shareSettings: {
            select: {
              permission: true,
              accessMode: true,
              expiresAt: true,
              revokedAt: true,
              createdAt: true,
            },
          },
          _count: {
            select: {
              invitations: true,
              guestAccesses: true,
            },
          },
        },
      }),
      prisma.room.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        rooms: rooms.map((room) => ({
          ...room,
          ownerType: "TOKEN_BASED",
        })),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error("Admin room listing error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load rooms.",
    });
  }
});

router.get("/:roomId", requirePermission("rooms:read"), async (req, res) => {
  try {
    const roomId = z.string().min(1).max(128).safeParse(req.params.roomId);

    if (!roomId.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid room ID.",
      });
    }

    const room = await prisma.room.findUnique({
      where: { id: roomId.data },
      select: {
        id: true,
        name: true,
        revision: true,
        createdAt: true,
        updatedAt: true,
        shareSettings: {
          select: {
            id: true,
            permission: true,
            accessMode: true,
            expiresAt: true,
            revokedAt: true,
            createdAt: true,
            updatedAt: true,
            accessRequests: {
              orderBy: { createdAt: "desc" },
              take: 50,
              select: {
                id: true,
                participantName: true,
                status: true,
                createdAt: true,
                updatedAt: true,
                reviewedAt: true,
              },
            },
          },
        },
        invitations: {
          orderBy: { createdAt: "desc" },
          take: 50,
          select: {
            id: true,
            permission: true,
            expiresAt: true,
            revokedAt: true,
            createdAt: true,
            _count: {
              select: {
                guestAccesses: true,
              },
            },
          },
        },
        guestAccesses: {
          orderBy: { createdAt: "desc" },
          take: 100,
          select: {
            id: true,
            participantName: true,
            permission: true,
            sourceShareSettingsId: true,
            sourceInviteId: true,
            expiresAt: true,
            revokedAt: true,
            createdAt: true,
          },
        },
        _count: {
          select: {
            invitations: true,
            guestAccesses: true,
          },
        },
      },
    });

    if (!room) {
      return res.status(404).json({
        success: false,
        message: "Room not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        room: {
          ...room,
          ownerType: "TOKEN_BASED",
        },
      },
    });
  } catch (error) {
    console.error("Admin room detail error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load room details.",
    });
  }
});

router.post(
  "/:roomId/revoke-access",
  requirePermission("rooms:manage"),
  async (req, res) => {
    try {
      const roomId = z.string().min(1).max(128).safeParse(req.params.roomId);

      if (!roomId.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid room ID.",
        });
      }

      const actor = req.adminUser;

      if (!actor) {
        return res.status(401).json({
          success: false,
          message: "Authentication required.",
        });
      }

      const revokedAt = new Date();

      const result = await prisma.$transaction(async (transaction) => {
        const room = await transaction.room.findUnique({
          where: { id: roomId.data },
          select: { id: true, name: true },
        });

        if (!room) {
          return null;
        }

        const shareSettings = await transaction.boardShareSettings.findUnique({
          where: { roomId: room.id },
          select: { id: true },
        });

        const shareResult = await transaction.boardShareSettings.updateMany({
          where: {
            roomId: room.id,
            revokedAt: null,
          },
          data: { revokedAt },
        });

        const invitationResult = await transaction.boardInvite.updateMany({
          where: {
            roomId: room.id,
            revokedAt: null,
          },
          data: { revokedAt },
        });

        const guestResult = await transaction.boardGuestAccess.updateMany({
          where: {
            roomId: room.id,
            revokedAt: null,
          },
          data: { revokedAt },
        });

        let rejectedRequests = 0;

        if (shareSettings) {
          const requestResult = await transaction.boardAccessRequest.updateMany(
            {
              where: {
                shareSettingsId: shareSettings.id,
                status: "PENDING",
              },
              data: {
                status: "REJECTED",
                reviewedAt: revokedAt,
              },
            },
          );

          rejectedRequests = requestResult.count;
        }

        const revoked = {
          shareSettings: shareResult.count,
          invitations: invitationResult.count,
          guestAccesses: guestResult.count,
          rejectedRequests,
        };

        if (Object.values(revoked).some((count) => count > 0)) {
          await createAdminAuditLog(transaction, actor, {
            action: "ROOM_ACCESS_REVOKED",
            targetType: "ROOM",
            targetId: room.id,
            targetLabel: room.name,
            metadata: revoked,
          });
        }

        return {
          room,
          revoked,
        };
      });

      if (!result) {
        return res.status(404).json({
          success: false,
          message: "Room not found.",
        });
      }

      console.info("Admin room access revoked:", {
        roomId: result.room.id,
        roomName: result.room.name,
        revoked: result.revoked,
      });

      return res.status(200).json({
        success: true,
        message: "Room sharing and active guest access have been revoked.",
        data: result,
      });
    } catch (error) {
      console.error("Admin room access revocation error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to revoke room access.",
      });
    }
  },
);

router.delete(
  "/:roomId",
  requirePermission("rooms:manage"),
  async (req, res) => {
    try {
      const roomId = z.string().min(1).max(128).safeParse(req.params.roomId);

      if (!roomId.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid room ID.",
        });
      }

      const actor = req.adminUser;

      if (!actor) {
        return res.status(401).json({
          success: false,
          message: "Authentication required.",
        });
      }

      const deletedRoom = await prisma.$transaction(async (transaction) => {
        const room = await transaction.room.findUnique({
          where: { id: roomId.data },
          select: {
            id: true,
            name: true,
          },
        });

        if (!room) {
          return null;
        }

        await createAdminAuditLog(transaction, actor, {
          action: "ROOM_DELETED",
          targetType: "ROOM",
          targetId: room.id,
          targetLabel: room.name,
        });

        await transaction.room.delete({
          where: { id: room.id },
        });

        return room;
      });

      if (!deletedRoom) {
        return res.status(404).json({
          success: false,
          message: "Room not found.",
        });
      }

      console.info("Admin room deleted:", {
        roomId: deletedRoom.id,
        roomName: deletedRoom.name,
      });

      return res.status(200).json({
        success: true,
        message: "Room permanently deleted.",
        data: { room: deletedRoom },
      });
    } catch (error) {
      console.error("Admin room deletion error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to delete room.",
      });
    }
  },
);

export default router;
