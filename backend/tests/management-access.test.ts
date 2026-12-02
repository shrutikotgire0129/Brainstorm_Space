import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { prisma } from "../src/lib/prisma";
import {
  getDepartmentAccess,
  getManagementAccess,
  isDepartmentHead,
} from "../src/services/management-access";

const suffix = randomUUID();

const organizationSlug = `management-test-${suffix}`;
const otherOrganizationSlug = `management-other-${suffix}`;

const testUsers: string[] = [];

let organizationId: string;
let otherOrganizationId: string;
let technologyId: string;
let operationsId: string;
let otherTechnologyId: string;

let headUserId: string;
let memberUserId: string;
let inactiveUserId: string;
let adminWithoutMembershipId: string;

async function createTestUser(role: "USER" | "SUPER_ADMIN" = "USER") {
  const user = await prisma.user.create({
    data: {
      name: "Management Access Test",
      email: `management-${randomUUID()}@test.invalid`,
      passwordHash: "test-password-hash",
      role,
    },
    select: { id: true },
  });

  testUsers.push(user.id);
  return user.id;
}

before(async () => {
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
      "Management tests only support the local brainstorm_space database.",
    );
  }

  const organization = await prisma.organization.create({
    data: {
      name: "Management Access Test",
      slug: organizationSlug,
      departments: {
        create: [
          { name: "Technology", slug: "technology" },
          { name: "Operations", slug: "operations" },
        ],
      },
    },
    include: { departments: true },
  });

  organizationId = organization.id;
  technologyId = organization.departments.find(
    (department) => department.slug === "technology",
  )!.id;
  operationsId = organization.departments.find(
    (department) => department.slug === "operations",
  )!.id;

  const otherOrganization = await prisma.organization.create({
    data: {
      name: "Other Management Test",
      slug: otherOrganizationSlug,
      departments: {
        create: {
          name: "Technology",
          slug: "technology",
        },
      },
    },
    include: { departments: true },
  });

  otherOrganizationId = otherOrganization.id;
  otherTechnologyId = otherOrganization.departments[0].id;

  headUserId = await createTestUser();
  memberUserId = await createTestUser();
  inactiveUserId = await createTestUser();
  adminWithoutMembershipId = await createTestUser("SUPER_ADMIN");

  const headMembership = await prisma.organizationMembership.create({
    data: {
      organizationId,
      userId: headUserId,
    },
  });

  const memberMembership = await prisma.organizationMembership.create({
    data: {
      organizationId,
      userId: memberUserId,
    },
  });

  const inactiveMembership = await prisma.organizationMembership.create({
    data: {
      organizationId,
      userId: inactiveUserId,
      status: "INACTIVE",
    },
  });

  await prisma.departmentMembership.create({
    data: {
      organizationMembershipId: headMembership.id,
      departmentId: technologyId,
      role: "HEAD",
    },
  });

  await prisma.departmentMembership.create({
    data: {
      organizationMembershipId: memberMembership.id,
      departmentId: technologyId,
      role: "MEMBER",
    },
  });

  await prisma.departmentMembership.create({
    data: {
      organizationMembershipId: memberMembership.id,
      departmentId: otherTechnologyId,
      role: "HEAD",
    },
  });

  await prisma.departmentMembership.create({
    data: {
      organizationMembershipId: inactiveMembership.id,
      departmentId: operationsId,
      role: "HEAD",
    },
  });
});

after(async () => {
  try {
    if (organizationId) {
      await prisma.organization.deleteMany({
        where: { id: organizationId },
      });
    }

    if (otherOrganizationId) {
      await prisma.organization.deleteMany({
        where: { id: otherOrganizationId },
      });
    }

    if (testUsers.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: testUsers } },
      });
    }
  } finally {
    await prisma.$disconnect();
  }
});

describe("Management access service", () => {
  it("resolves active organization and department membership", async () => {
    const access = await getManagementAccess(headUserId, organizationSlug);

    assert.ok(access);
    assert.equal(access.organization.id, organizationId);
    assert.equal(access.departments.length, 1);
    assert.equal(access.departments[0].departmentSlug, "technology");
    assert.equal(access.departments[0].role, "HEAD");
  });

  it("allows a department member without granting head privileges", async () => {
    const department = await getDepartmentAccess(
      memberUserId,
      "technology",
      organizationSlug,
    );

    assert.ok(department);
    assert.equal(department.role, "MEMBER");

    const isHead = await isDepartmentHead(
      memberUserId,
      "technology",
      organizationSlug,
    );

    assert.equal(isHead, false);
  });

  it("recognizes an active department head", async () => {
    const isHead = await isDepartmentHead(
      headUserId,
      "technology",
      organizationSlug,
    );

    assert.equal(isHead, true);
  });

  it("denies access to departments without membership", async () => {
    const department = await getDepartmentAccess(
      memberUserId,
      "operations",
      organizationSlug,
    );

    assert.equal(department, null);
  });

  it("does not grant access from inactive organization membership", async () => {
    const access = await getManagementAccess(inactiveUserId, organizationSlug);

    assert.equal(access, null);
  });

  it("does not grant management access based on SUPER_ADMIN alone", async () => {
    const access = await getManagementAccess(
      adminWithoutMembershipId,
      organizationSlug,
    );

    assert.equal(access, null);
  });

  it("does not expose a department belonging to another organization", async () => {
    const access = await getManagementAccess(memberUserId, organizationSlug);

    assert.ok(access);

    assert.equal(
      access.departments.some(
        (department) => department.departmentId === otherTechnologyId,
      ),
      false,
    );
  });

  it("does not grant access when the organization slug does not match", async () => {
    const access = await getManagementAccess(headUserId, otherOrganizationSlug);

    assert.equal(access, null);
  });
});
