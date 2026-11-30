import { prisma } from "../src/lib/prisma";

const ADMIN_ROLES = [
  "SUPER_ADMIN",
  "OPS_ADMIN",
  "PEOPLE_ADMIN",
] as const;

type AdminRole = (typeof ADMIN_ROLES)[number];

async function main() {
  const [rawEmail, rawRole, ...extraArgs] = process.argv.slice(2);

  if (
    !rawEmail ||
    !rawRole ||
    extraArgs.length > 0 ||
    !rawEmail.includes("@")
  ) {
    throw new Error(
      "Usage: pnpm grant-admin-role <email> <SUPER_ADMIN|OPS_ADMIN|PEOPLE_ADMIN>",
    );
  }

  const email = rawEmail.trim().toLowerCase();
  const role = rawRole.trim().toUpperCase();

  if (!ADMIN_ROLES.includes(role as AdminRole)) {
    throw new Error(
      `Invalid administrator role. Allowed roles: ${ADMIN_ROLES.join(", ")}`,
    );
  }

  const existingUser = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      role: true,
    },
  });

  if (!existingUser) {
    throw new Error(`No account found for ${email}.`);
  }

  if (existingUser.role === role) {
    console.log(`${email} already has the ${role} role.`);
    return;
  }

  const updatedUser = await prisma.user.update({
    where: { id: existingUser.id },
    data: { role: role as AdminRole },
    select: {
      email: true,
      role: true,
    },
  });

  console.log("Administrator role updated successfully.");
  console.log(`Email: ${updatedUser.email}`);
  console.log(`Role: ${updatedUser.role}`);
}

main()
  .catch((error: unknown) => {
    console.error(
      error instanceof Error ? error.message : "Role update failed.",
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
