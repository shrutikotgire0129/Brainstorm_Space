import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import express from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { prisma } from "../src/lib/prisma";
import { generateSecureToken, hashToken } from "../src/lib/owner-auth";
import managementRoutes from "../src/routes/management.routes";

const MANAGEMENT_ORGANIZATION_SLUG = "brainstorm-space";

const suffix = randomUUID();
const TEST_AUTH_PROXY_SECRET = `management-people-test-${suffix}`;
const originalAuthProxySecret = process.env.AUTH_PROXY_SECRET;

const sessionTokens = new Map<string, string>();

const createdUserIds: string[] = [];
const createdSessionIds: string[] = [];
const createdOrganizationMembershipIds: string[] = [];
const createdDepartmentMembershipIds: string[] = [];
const createdOrganizationIds: string[] = [];

let organizationId = "";
let peopleDepartmentId = "";

let baselineSummary = {
  totalMembers: 0,
  activeMembers: 0,
  inactiveMembers: 0,
  activeAccounts: 0,
  suspendedAccounts: 0,
  departmentCount: 0,
};

let baselinePeopleDistribution = {
  totalMembers: 0,
  activeMembers: 0,
  inactiveMembers: 0,
  heads: 0,
  members: 0,
};

let headUserId = "";
let memberUserId = "";
let inactiveMembershipUserId = "";
let suspendedAccountUserId = "";
let outsiderUserId = "";

let server: Server | null = null;
let baseUrl = "";

async function createTestSession(userId: string): Promise<void> {
  const token = generateSecureToken();

  const session = await prisma.userSession.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
    select: {
      id: true,
    },
  });

  createdSessionIds.push(session.id);
  sessionTokens.set(userId, token);
}

async function createTestUser(
  name: string,
  status: "ACTIVE" | "SUSPENDED" = "ACTIVE",
): Promise<string> {
  const user = await prisma.user.create({
    data: {
      name,
      email: `management-people-${randomUUID()}@test.invalid`,
      passwordHash: `test-password-hash-${randomUUID()}`,
      status,
    },
    select: {
      id: true,
    },
  });

  createdUserIds.push(user.id);
  await createTestSession(user.id);

  return user.id;
}

function cookieFor(userId: string): string {
  const token = sessionTokens.get(userId);

  assert.ok(token, "Test session token must exist");

  return `brainstorm_space_session=${token}`;
}

async function requestManagement(
  path: string,
  userId: string,
  method = "GET",
  body?: unknown,
): Promise<Response> {
  const headers: Record<string, string> = {
    Cookie: cookieFor(userId),
    "x-auth-proxy-secret": TEST_AUTH_PROXY_SECRET,
  };

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  return fetch(`${baseUrl}/api/management${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function createOrganizationMembership(
  userId: string,
  targetOrganizationId: string,
  status: "ACTIVE" | "INACTIVE",
): Promise<string> {
  const membership = await prisma.organizationMembership.create({
    data: {
      userId,
      organizationId: targetOrganizationId,
      status,
    },
    select: {
      id: true,
    },
  });

  createdOrganizationMembershipIds.push(membership.id);

  return membership.id;
}

async function createPeopleDepartmentMembership(
  organizationMembershipId: string,
  role: "HEAD" | "MEMBER",
): Promise<void> {
  const membership = await prisma.departmentMembership.create({
    data: {
      organizationMembershipId,
      departmentId: peopleDepartmentId,
      role,
      status: "ACTIVE",
    },
    select: {
      id: true,
    },
  });

  createdDepartmentMembershipIds.push(membership.id);
}

async function readJson(response: Response): Promise<{
  success?: boolean;
  data?: Record<string, unknown> | unknown[];
  error?: string;
  message?: string;
}> {
  return response.json() as Promise<{
    success?: boolean;
    data?: Record<string, unknown> | unknown[];
    error?: string;
    message?: string;
  }>;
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
      "Management People tests only support the local brainstorm_space database.",
    );
  }

  process.env.AUTH_PROXY_SECRET = TEST_AUTH_PROXY_SECRET;

  const organization = await prisma.organization.findUnique({
    where: {
      slug: MANAGEMENT_ORGANIZATION_SLUG,
    },
    select: {
      id: true,
    },
  });

  if (!organization) {
    throw new Error(
      `Organization "${MANAGEMENT_ORGANIZATION_SLUG}" must exist before running Management People tests.`,
    );
  }

  organizationId = organization.id;

  const peopleDepartment = await prisma.department.findFirst({
    where: {
      organizationId,
      slug: "people",
    },
    select: {
      id: true,
    },
  });

  if (!peopleDepartment) {
    throw new Error(
      "The People department must exist before running Management People tests.",
    );
  }

  peopleDepartmentId = peopleDepartment.id;

  // Capture existing organization metrics before adding test fixtures.
  const [existingMemberships, existingPeopleMemberships, departmentCount] =
    await Promise.all([
      prisma.organizationMembership.findMany({
        where: {
          organizationId,
        },
        select: {
          status: true,
          user: {
            select: {
              status: true,
            },
          },
        },
      }),

      prisma.departmentMembership.findMany({
        where: {
          departmentId: peopleDepartmentId,
        },
        select: {
          role: true,
          status: true,
        },
      }),

      prisma.department.count({
        where: {
          organizationId,
        },
      }),
    ]);

  baselineSummary = {
    totalMembers: existingMemberships.length,
    activeMembers: existingMemberships.filter(
      (entry) => entry.status === "ACTIVE",
    ).length,
    inactiveMembers: existingMemberships.filter(
      (entry) => entry.status === "INACTIVE",
    ).length,
    activeAccounts: existingMemberships.filter(
      (entry) => entry.user.status === "ACTIVE",
    ).length,
    suspendedAccounts: existingMemberships.filter(
      (entry) => entry.user.status === "SUSPENDED",
    ).length,
    departmentCount,
  };

  baselinePeopleDistribution = {
    totalMembers: existingPeopleMemberships.length,
    activeMembers: existingPeopleMemberships.filter(
      (entry) => entry.status === "ACTIVE",
    ).length,
    inactiveMembers: existingPeopleMemberships.filter(
      (entry) => entry.status === "INACTIVE",
    ).length,
    heads: existingPeopleMemberships.filter((entry) => entry.role === "HEAD")
      .length,
    members: existingPeopleMemberships.filter(
      (entry) => entry.role === "MEMBER",
    ).length,
  };

  // People HEAD fixture.
  headUserId = await createTestUser("People Test HEAD");

  const headMembershipId = await createOrganizationMembership(
    headUserId,
    organizationId,
    "ACTIVE",
  );

  await createPeopleDepartmentMembership(headMembershipId, "HEAD");

  // People MEMBER fixture.
  memberUserId = await createTestUser("People Test MEMBER");

  const memberMembershipId = await createOrganizationMembership(
    memberUserId,
    organizationId,
    "ACTIVE",
  );

  await createPeopleDepartmentMembership(memberMembershipId, "MEMBER");

  // Inactive organization membership fixture.
  inactiveMembershipUserId = await createTestUser(
    "People Test Inactive Membership",
  );

  await createOrganizationMembership(
    inactiveMembershipUserId,
    organizationId,
    "INACTIVE",
  );

  // Suspended account with an active organization membership.
  suspendedAccountUserId = await createTestUser(
    "People Test Suspended Account",
    "SUSPENDED",
  );

  await createOrganizationMembership(
    suspendedAccountUserId,
    organizationId,
    "ACTIVE",
  );

  // Separate organization and outsider fixture.
  const outsiderOrganization = await prisma.organization.create({
    data: {
      name: `People Isolation Test ${suffix}`,
      slug: `people-isolation-${suffix}`,
    },
    select: {
      id: true,
    },
  });

  createdOrganizationIds.push(outsiderOrganization.id);

  outsiderUserId = await createTestUser("People Test External User");

  await createOrganizationMembership(
    outsiderUserId,
    outsiderOrganization.id,
    "ACTIVE",
  );

  const app = express();

  app.use(express.json());
  app.use("/api/management", managementRoutes);

  server = createServer(app);

  await new Promise<void>((resolve, reject) => {
    server?.once("error", reject);
    server?.listen(0, "127.0.0.1", () => resolve());
  });

  const address = server.address() as AddressInfo;

  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (server?.listening) {
    await new Promise<void>((resolve, reject) => {
      server?.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
  }

  if (createdDepartmentMembershipIds.length > 0) {
    await prisma.departmentMembership.deleteMany({
      where: {
        id: {
          in: createdDepartmentMembershipIds,
        },
      },
    });
  }

  if (createdOrganizationMembershipIds.length > 0) {
    await prisma.organizationMembership.deleteMany({
      where: {
        id: {
          in: createdOrganizationMembershipIds,
        },
      },
    });
  }

  if (createdSessionIds.length > 0) {
    await prisma.userSession.deleteMany({
      where: {
        id: {
          in: createdSessionIds,
        },
      },
    });
  }

  if (createdUserIds.length > 0) {
    await prisma.user.deleteMany({
      where: {
        id: {
          in: createdUserIds,
        },
      },
    });
  }

  if (createdOrganizationIds.length > 0) {
    await prisma.organization.deleteMany({
      where: {
        id: {
          in: createdOrganizationIds,
        },
      },
    });
  }

  process.env.AUTH_PROXY_SECRET = originalAuthProxySecret;

  await prisma.$disconnect();
});

describe("People department authorization", () => {
  it("allows a People HEAD to read the organization-wide directory", async () => {
    const response = await requestManagement(
      "/departments/people/people-overview",
      headUserId,
    );

    assert.equal(response.status, 200);

    const body = await readJson(response);

    assert.equal(body.success, true);
    assert.ok(body.data);

    const data = body.data as Record<string, unknown>;

    assert.equal(data.organization instanceof Object, true);
    assert.ok(Array.isArray(data.members));
    assert.ok(Array.isArray(data.departmentDistribution));
  });

  it("allows a People MEMBER to read the same directory", async () => {
    const response = await requestManagement(
      "/departments/people/people-overview",
      memberUserId,
    );

    assert.equal(response.status, 200);

    const body = await readJson(response);

    assert.equal(body.success, true);
    assert.ok(body.data);
    assert.ok(Array.isArray((body.data as Record<string, unknown>).members));
  });

  it("returns identical directory data to People HEAD and MEMBER", async () => {
    const [headResponse, memberResponse] = await Promise.all([
      requestManagement("/departments/people/people-overview", headUserId),
      requestManagement("/departments/people/people-overview", memberUserId),
    ]);

    assert.equal(headResponse.status, 200);
    assert.equal(memberResponse.status, 200);

    const headBody = await readJson(headResponse);
    const memberBody = await readJson(memberResponse);

    assert.deepEqual(headBody.data, memberBody.data);
  });

  it("includes active and inactive organization memberships in the directory", async () => {
    const response = await requestManagement(
      "/departments/people/people-overview",
      headUserId,
    );

    assert.equal(response.status, 200);

    const body = await readJson(response);
    const data = body.data as Record<string, unknown>;
    const members = data.members as Array<Record<string, unknown>>;

    assert.equal(members.length, baselineSummary.totalMembers + 4);

    const inactiveMember = members.find(
      (member) => member.id === inactiveMembershipUserId,
    );

    assert.ok(inactiveMember);
    assert.equal(inactiveMember.membershipStatus, "INACTIVE");
  });

  it("calculates organization account and membership metrics correctly", async () => {
    const response = await requestManagement(
      "/departments/people/people-overview",
      headUserId,
    );

    assert.equal(response.status, 200);

    const body = await readJson(response);
    const data = body.data as Record<string, unknown>;
    const summary = data.summary as Record<string, number>;

    assert.equal(summary.totalMembers, baselineSummary.totalMembers + 4);
    assert.equal(summary.activeMembers, baselineSummary.activeMembers + 3);
    assert.equal(summary.inactiveMembers, baselineSummary.inactiveMembers + 1);
    assert.equal(summary.activeAccounts, baselineSummary.activeAccounts + 3);
    assert.equal(
      summary.suspendedAccounts,
      baselineSummary.suspendedAccounts + 1,
    );
    assert.equal(summary.departmentCount, baselineSummary.departmentCount);
  });

  it("calculates People department distribution correctly", async () => {
    const response = await requestManagement(
      "/departments/people/people-overview",
      headUserId,
    );

    assert.equal(response.status, 200);

    const body = await readJson(response);

    const data = body.data as Record<string, unknown>;

    const distribution = data.departmentDistribution as Array<
      Record<string, unknown>
    >;

    const peopleDepartment = distribution.find(
      (department) => department.departmentSlug === "people",
    );

    assert.ok(peopleDepartment);

    assert.equal(
      peopleDepartment.totalMembers,
      baselinePeopleDistribution.totalMembers + 2,
    );
    assert.equal(
      peopleDepartment.activeMembers,
      baselinePeopleDistribution.activeMembers + 2,
    );
    assert.equal(
      peopleDepartment.inactiveMembers,
      baselinePeopleDistribution.inactiveMembers,
    );
    assert.equal(peopleDepartment.heads, baselinePeopleDistribution.heads + 1);
    assert.equal(
      peopleDepartment.members,
      baselinePeopleDistribution.members + 1,
    );
  });

  it("does not expose users belonging to another organization", async () => {
    const response = await requestManagement(
      "/departments/people/people-overview",
      headUserId,
    );

    assert.equal(response.status, 200);

    const body = await readJson(response);
    const data = body.data as Record<string, unknown>;
    const members = data.members as Array<Record<string, unknown>>;

    const outsider = members.find((member) => member.id === outsiderUserId);

    assert.equal(outsider, undefined);
    assert.equal(members.length, baselineSummary.totalMembers + 4);
  });

  it("does not expose password hashes or session tokens", async () => {
    const response = await requestManagement(
      "/departments/people/people-overview",
      headUserId,
    );

    assert.equal(response.status, 200);

    const responseText = await response.text();

    assert.equal(responseText.includes("passwordHash"), false);
    assert.equal(responseText.includes("test-password-hash"), false);
    assert.equal(responseText.includes("tokenHash"), false);

    for (const token of sessionTokens.values()) {
      assert.equal(responseText.includes(token), false);
    }
  });

  it("denies access when the user lacks membership in the requested department", async () => {
    const response = await requestManagement(
      "/departments/marketing/people-overview",
      headUserId,
    );

    assert.equal(response.status, 403);
  });

  it("does not provide mutation access to People MEMBER", async () => {
    const response = await requestManagement(
      "/departments/people/people-overview",
      memberUserId,
      "POST",
      {
        name: "Unauthorized modification",
      },
    );

    assert.equal(response.status, 404);
  });

  it("does not provide mutation access to People HEAD", async () => {
    const response = await requestManagement(
      "/departments/people/people-overview",
      headUserId,
      "POST",
      {
        name: "Unauthorized modification",
      },
    );

    assert.equal(response.status, 404);
  });
});
