import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { Prisma } from "../src/generated/prisma/client";
import { prisma } from "../src/lib/prisma";

const ADMIN_ROLES = ["SUPER_ADMIN", "OPS_ADMIN", "PEOPLE_ADMIN"] as const;

async function main() {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured.");
  }

  const databaseUrl = new URL(connectionString);
  const databaseName = decodeURIComponent(
    databaseUrl.pathname.replace(/^\/+/, ""),
  );

  if (
    databaseUrl.protocol !== "postgresql:" ||
    !databaseUrl.hostname.endsWith(".neon.tech") ||
    databaseName !== "brainstorm-space"
  ) {
    throw new Error(
      "Refusing to run: DATABASE_URL is not the expected Neon production database.",
    );
  }

  const rl = createInterface({ input: stdin, output: stdout });

  try {
    const email = (await rl.question("Enter your production login email: "))
      .trim()
      .toLowerCase();

    if (!email || !email.includes("@")) {
      throw new Error("A valid email address is required.");
    }

    const confirmation = await rl.question(
      `Type ${email} to confirm first-admin bootstrap: `,
    );

    if (confirmation.trim().toLowerCase() !== email) {
      throw new Error("Confirmation did not match. No changes made.");
    }

    await prisma.$transaction(
      async (tx) => {
        const user = await tx.user.findUnique({
          where: { email },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            status: true,
          },
        });

        if (!user) {
          throw new Error("No account found for that email.");
        }

        if (user.status !== "ACTIVE") {
          throw new Error("The account is not active. No changes made.");
        }

        if (user.role !== "USER") {
          throw new Error(
            `Expected USER role, but found ${user.role}. No changes made.`,
          );
        }

        const existingAdmin = await tx.user.findFirst({
          where: {
            role: { in: [...ADMIN_ROLES] },
          },
          select: { id: true },
        });

        if (existingAdmin) {
          throw new Error(
            "An administrator account already exists. Use the admin panel instead.",
          );
        }

        await tx.user.update({
          where: { id: user.id },
          data: { role: "SUPER_ADMIN" },
        });

        await tx.adminAuditLog.create({
          data: {
            actorId: null,
            actorName: "System bootstrap",
            actorEmail: "system-bootstrap@internal.invalid",
            actorRole: "SUPER_ADMIN",
            action: "USER_ROLE_UPDATED",
            targetType: "USER",
            targetId: user.id,
            targetLabel: user.email,
            metadata: {
              source: "FIRST_ADMIN_BOOTSTRAP",
              previousRole: "USER",
              newRole: "SUPER_ADMIN",
            },
          },
        });

        console.log("First SUPER_ADMIN account created successfully.");
        console.log(`Account: ${user.email}`);
        console.log("Audit event recorded.");
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  } finally {
    rl.close();
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Bootstrap failed.");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
