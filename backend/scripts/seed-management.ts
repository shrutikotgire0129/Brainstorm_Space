import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { prisma } from "../src/lib/prisma";

const ORGANIZATION = {
  name: "Brainstorm Space",
  slug: "brainstorm-space",
};

const DEPARTMENTS = [
  { name: "Technology", slug: "technology" },
  { name: "Operations", slug: "operations" },
  { name: "People", slug: "people" },
  { name: "Design", slug: "design" },
  { name: "Marketing", slug: "marketing" },
] as const;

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
    !["postgresql:", "postgres:"].includes(databaseUrl.protocol) ||
    !["localhost", "127.0.0.1", "::1"].includes(databaseUrl.hostname) ||
    databaseName !== "brainstorm_space"
  ) {
    throw new Error(
      "Refusing to run: this script only supports the local brainstorm_space database.",
    );
  }

  const rl = createInterface({ input: stdin, output: stdout });

  try {
    console.log("Internal management initialization");
    console.log(`Database: ${databaseName}`);
    console.log(`Organization: ${ORGANIZATION.name}`);
    console.log("Departments:");

    for (const department of DEPARTMENTS) {
      console.log(`- ${department.name}`);
    }

    console.log("\nNo users or department memberships will be assigned.");

    const confirmation = await rl.question(
      `\nType ${ORGANIZATION.slug} to continue: `,
    );

    if (confirmation.trim() !== ORGANIZATION.slug) {
      throw new Error("Confirmation did not match. No changes made.");
    }

    await prisma.$transaction(async (tx) => {
      const organization = await tx.organization.upsert({
        where: { slug: ORGANIZATION.slug },
        create: ORGANIZATION,
        update: {},
      });

      for (const department of DEPARTMENTS) {
        await tx.department.upsert({
          where: {
            organizationId_slug: {
              organizationId: organization.id,
              slug: department.slug,
            },
          },
          create: {
            organizationId: organization.id,
            ...department,
          },
          update: {},
        });
      }

      console.log("\nOrganization initialized successfully.");
      console.log(`Organization: ${organization.name}`);
      console.log(`Departments initialized: ${DEPARTMENTS.length}`);
      console.log("Existing records were preserved.");
      console.log("No users or memberships were modified.");
    });
  } finally {
    rl.close();
  }
}

main()
  .catch((error: unknown) => {
    console.error(
      error instanceof Error
        ? error.message
        : "Management initialization failed.",
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
