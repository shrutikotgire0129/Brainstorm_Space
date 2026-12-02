import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import express from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { prisma } from "../src/lib/prisma";
import { generateSecureToken, hashToken } from "../src/lib/owner-auth";
import {
  requireDepartmentHead,
  requireDepartmentMembership,
  requireManagementSession,
} from "../src/middleware/management-auth";
import managementRoutes from "../src/routes/management.routes";
import { MANAGEMENT_ORGANIZATION_SLUG } from "../src/services/management-access";

const suffix = randomUUID();
const testDepartmentSlug = `management-auth-${suffix}`;
const TEST_AUTH_PROXY_SECRET = `management-test-${randomUUID()}`;
const originalAuthProxySecret = process.env.AUTH_PROXY_SECRET;

const testUserIds: string[] = [];
const sessionTokens = new Map<string, string>();

let server: Server;
let baseUrl: string;
let organizationId: string;
let testDepartmentId: string;

let organizationOnlyUserId: string;
let departmentMemberUserId: string;
let departmentHeadUserId: string;
let userWithoutMembershipId: string;

let otherDepartmentSlug: string;
let otherDepartmentUserId: string;
let inactiveDepartmentMemberUserId: string;

async function createTestUser() {
  const user = await prisma.user.create({
    data: {
      name: "Management Auth Test",
      email: `management-auth-${randomUUID()}@test.invalid`,
      passwordHash: "test-password-hash",
    },
    select: { id: true },
  });

  testUserIds.push(user.id);

  const token = generateSecureToken();

  await prisma.userSession.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  });

  sessionTokens.set(user.id, token);

  return user.id;
}

function cookieFor(userId: string): string {
  const token = sessionTokens.get(userId);

  assert.ok(token, "Test session token must exist");

  return `brainstorm_space_session=${token}`;
}

async function request(path: string, userId?: string, customCookie?: string) {
  const headers: Record<string, string> = {};

  if (customCookie !== undefined) {
    headers.Cookie = customCookie;
  } else if (userId) {
    headers.Cookie = cookieFor(userId);
  }

  return fetch(`${baseUrl}${path}`, { headers });
}

async function requestManagement(
  path: string,
  userId?: string,
  customCookie?: string,
  proxySecret: string | null = TEST_AUTH_PROXY_SECRET,
) {
  const headers: Record<string, string> = {};

  if (customCookie !== undefined) {
    headers.Cookie = customCookie;
  } else if (userId) {
    headers.Cookie = cookieFor(userId);
  }

  if (proxySecret !== null) {
    headers["x-auth-proxy-secret"] = proxySecret;
  }

  return fetch(`${baseUrl}/api/management${path}`, { headers });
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
      "Management middleware tests only support the local brainstorm_space database.",
    );
  }

  process.env.AUTH_PROXY_SECRET = TEST_AUTH_PROXY_SECRET;

  const organization = await prisma.organization.findUnique({
    where: { slug: MANAGEMENT_ORGANIZATION_SLUG },
    select: {
      id: true,
    },
  });

  if (!organization) {
    throw new Error(
      "Brainstorm Space organization is missing. Run the local management seed first.",
    );
  }

  organizationId = organization.id;

  const department = await prisma.department.create({
    data: {
      organizationId,
      name: "Management Auth Test Department",
      slug: testDepartmentSlug,
    },
    select: { id: true },
  });

  testDepartmentId = department.id;

  otherDepartmentSlug = `management-auth-operations-${suffix}`;

  const otherDepartment = await prisma.department.create({
    data: {
      organizationId,
      name: "Management Auth Test Operations",
      slug: otherDepartmentSlug,
    },
    select: { id: true },
  });

  userWithoutMembershipId = await createTestUser();
  organizationOnlyUserId = await createTestUser();
  departmentMemberUserId = await createTestUser();
  departmentHeadUserId = await createTestUser();
  otherDepartmentUserId = await createTestUser();
  inactiveDepartmentMemberUserId = await createTestUser();

  // A platform administrator must not receive management access automatically.
  await prisma.user.update({
    where: { id: userWithoutMembershipId },
    data: { role: "SUPER_ADMIN" },
  });

  const organizationMemberships = await Promise.all([
    prisma.organizationMembership.create({
      data: {
        organizationId,
        userId: organizationOnlyUserId,
      },
      select: { id: true },
    }),
    prisma.organizationMembership.create({
      data: {
        organizationId,
        userId: departmentMemberUserId,
      },
      select: { id: true },
    }),
    prisma.organizationMembership.create({
      data: {
        organizationId,
        userId: departmentHeadUserId,
      },
      select: { id: true },
    }),
    prisma.organizationMembership.create({
      data: {
        organizationId,
        userId: otherDepartmentUserId,
      },
      select: { id: true },
    }),
    prisma.organizationMembership.create({
      data: {
        organizationId,
        userId: inactiveDepartmentMemberUserId,
      },
      select: { id: true },
    }),
  ]);

  await prisma.departmentMembership.createMany({
    data: [
      {
        organizationMembershipId: organizationMemberships[1].id,
        departmentId: testDepartmentId,
        role: "MEMBER",
      },
      {
        organizationMembershipId: organizationMemberships[2].id,
        departmentId: testDepartmentId,
        role: "HEAD",
      },
      {
        organizationMembershipId: organizationMemberships[3].id,
        departmentId: otherDepartment.id,
        role: "MEMBER",
      },
      {
        organizationMembershipId: organizationMemberships[4].id,
        departmentId: testDepartmentId,
        role: "MEMBER",
        status: "INACTIVE",
      },
    ],
  });

  const app = express();

  // Exercise the actual management API router and its authentication chain.
  app.use("/api/management", managementRoutes);

  // Keep the lower-level middleware tests as separate coverage.
  app.get("/management", requireManagementSession, (req, res) => {
    res.status(200).json({
      success: true,
      organization: req.managementAccess?.organization.slug,
    });
  });

  app.get(
    "/department",
    requireManagementSession,
    requireDepartmentMembership(testDepartmentSlug),
    (req, res) => {
      res.status(200).json({
        success: true,
        department: req.managementDepartment?.departmentSlug,
        role: req.managementDepartment?.role,
      });
    },
  );

  app.get(
    "/department/head",
    requireManagementSession,
    requireDepartmentHead(testDepartmentSlug),
    (req, res) => {
      res.status(200).json({
        success: true,
        department: req.managementDepartment?.departmentSlug,
        role: req.managementDepartment?.role,
      });
    },
  );

  server = createServer(app);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);

    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (server?.listening) {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
  }

  if (testDepartmentId) {
    await prisma.department.deleteMany({
      where: { id: testDepartmentId },
    });
  }

  if (testUserIds.length > 0) {
    await prisma.user.deleteMany({
      where: {
        id: { in: testUserIds },
      },
    });
  }

  if (originalAuthProxySecret === undefined) {
    delete process.env.AUTH_PROXY_SECRET;
  } else {
    process.env.AUTH_PROXY_SECRET = originalAuthProxySecret;
  }

  await prisma.$disconnect();
});

describe("Management authentication middleware", () => {
  it("rejects requests without a session cookie", async () => {
    const response = await request("/management");

    assert.equal(response.status, 401);
  });

  it("rejects an invalid session token", async () => {
    const response = await request(
      "/management",
      undefined,
      `brainstorm_space_session=${generateSecureToken()}`,
    );

    assert.equal(response.status, 401);
  });

  it("rejects authenticated users without organization membership", async () => {
    const response = await request("/management", userWithoutMembershipId);

    assert.equal(response.status, 403);
  });

  it("allows an active organization member into management", async () => {
    const response = await request("/management", organizationOnlyUserId);

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.success, true);
    assert.equal(body.organization, MANAGEMENT_ORGANIZATION_SLUG);
  });

  it("denies access to departments without membership", async () => {
    const response = await request("/department", organizationOnlyUserId);

    assert.equal(response.status, 403);
  });

  it("allows department members but denies them HEAD privileges", async () => {
    const membershipResponse = await request(
      "/department",
      departmentMemberUserId,
    );

    assert.equal(membershipResponse.status, 200);

    const membershipBody = await membershipResponse.json();

    assert.equal(membershipBody.role, "MEMBER");

    const headResponse = await request(
      "/department/head",
      departmentMemberUserId,
    );

    assert.equal(headResponse.status, 403);
  });

  it("allows an active department HEAD to pass the HEAD check", async () => {
    const response = await request("/department/head", departmentHeadUserId);

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.success, true);
    assert.equal(body.department, testDepartmentSlug);
    assert.equal(body.role, "HEAD");
  });
});

describe("Management API authentication", () => {
  it("rejects requests without the trusted proxy secret", async () => {
    const response = await requestManagement(
      "/me",
      organizationOnlyUserId,
      undefined,
      null,
    );

    assert.equal(response.status, 401);
  });

  it("rejects requests with an incorrect trusted proxy secret", async () => {
    const response = await requestManagement(
      "/me",
      organizationOnlyUserId,
      undefined,
      "incorrect-secret",
    );

    assert.equal(response.status, 401);
  });

  it("rejects requests without a session even with a valid proxy secret", async () => {
    const response = await requestManagement("/me");

    assert.equal(response.status, 401);
  });

  it("rejects invalid sessions even with a valid proxy secret", async () => {
    const response = await requestManagement(
      "/me",
      undefined,
      `brainstorm_space_session=${generateSecureToken()}`,
    );

    assert.equal(response.status, 401);
  });

  it("denies a SUPER_ADMIN without internal organization membership", async () => {
    const response = await requestManagement("/me", userWithoutMembershipId);

    assert.equal(response.status, 403);
  });

  it("returns organization and department access for an active member", async () => {
    const response = await requestManagement("/me", departmentHeadUserId);

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.success, true);
    assert.equal(body.data.organization.slug, MANAGEMENT_ORGANIZATION_SLUG);
    assert.equal(body.data.user.id, departmentHeadUserId);

    assert.equal(body.data.departments.length, 1);
    assert.equal(body.data.departments[0].departmentSlug, testDepartmentSlug);
    assert.equal(body.data.departments[0].role, "HEAD");
  });

  it("returns an empty department list for an organization-only member", async () => {
    const response = await requestManagement("/me", organizationOnlyUserId);

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.success, true);
    assert.equal(body.data.organization.slug, MANAGEMENT_ORGANIZATION_SLUG);
    assert.deepEqual(body.data.departments, []);
  });

  it("allows a department HEAD to retrieve their workspace", async () => {
    const response = await requestManagement(
      `/departments/${testDepartmentSlug}`,
      departmentHeadUserId,
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.success, true);
    assert.equal(body.data.slug, testDepartmentSlug);
    assert.equal(body.data.currentUserRole, "HEAD");
    assert.equal(body.data.memberCount, 2);
  });

  it("allows a department MEMBER to retrieve their workspace", async () => {
    const response = await requestManagement(
      `/departments/${testDepartmentSlug}`,
      departmentMemberUserId,
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.data.currentUserRole, "MEMBER");
    assert.equal(body.data.slug, testDepartmentSlug);
  });

  it("denies a member access to another department workspace", async () => {
    const response = await requestManagement(
      `/departments/${otherDepartmentSlug}`,
      departmentMemberUserId,
    );

    assert.equal(response.status, 403);
  });

  it("denies an organization-only member access to a department workspace", async () => {
    const response = await requestManagement(
      `/departments/${testDepartmentSlug}`,
      organizationOnlyUserId,
    );

    assert.equal(response.status, 403);
  });

  it("does not return inactive department memberships", async () => {
    const response = await requestManagement(
      `/departments/${testDepartmentSlug}`,
      departmentHeadUserId,
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(
      body.data.members.some(
        (member: { id: string }) =>
          member.id === inactiveDepartmentMemberUserId,
      ),
      false,
    );
  });

  it("returns 401 for unauthenticated department workspace requests", async () => {
    const response = await requestManagement(
      `/departments/${testDepartmentSlug}`,
    );

    assert.equal(response.status, 401);
  });
});
