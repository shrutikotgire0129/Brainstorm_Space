import type { Prisma } from "../generated/prisma/client";
import type { PublicUser } from "../lib/user-auth";

type AdminAuditEvent = {
  action: string;
  targetType: "USER" | "ROOM" | "SYSTEM";
  targetId?: string | null;
  targetLabel?: string | null;
  metadata?: Prisma.InputJsonValue;
};

export async function createAdminAuditLog(
  transaction: Prisma.TransactionClient,
  actor: PublicUser,
  event: AdminAuditEvent,
): Promise<void> {
  await transaction.adminAuditLog.create({
    data: {
      actorId: actor.id,
      actorName: actor.name,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: event.action,
      targetType: event.targetType,
      targetId: event.targetId ?? null,
      targetLabel: event.targetLabel ?? null,
      metadata: event.metadata,
    },
  });
}
