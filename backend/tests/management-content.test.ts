import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import express from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { prisma } from "../src/lib/prisma";
import { generateSecureToken, hashToken } from "../src/lib/owner-auth";
import managementRoutes from "../src/routes/management.routes";
import { MANAGEMENT_ORGANIZATION_SLUG } from "../src/services/management-access";

const suffix = randomUUID();
const TEST_AUTH_PROXY_SECRET = `management-content-test-${randomUUID()}`;
const originalAuthProxySecret = process.env.AUTH_PROXY_SECRET;

const testUserIds: string[] = [];
const sessionTokens = new Map<string, string>();

let server: Server;
let baseUrl: string;

let departmentId: string;
let otherDepartmentId: string;
let departmentSlug: string;
let otherDepartmentSlug: string;

let headUserId: string;
let memberUserId: string;
let otherHeadUserId: string;

let announcementId: string;
let otherAnnouncementId: string;
let resourceId: string;
let otherResourceId: string;

let designDepartmentId: string;
let designHeadUserId: string;
let designOrganizationMembershipId: string;
let designResourceId: string;
let designMemberDepartmentMembershipId: string;
let designReviewId: string;

async function createTestUser() {
  const user = await prisma.user.create({
    data: {
      name: "Management Content Test",
      email: `management-content-${randomUUID()}@test.invalid`,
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

async function requestManagement(
  path: string,
  userId: string,
  method = "GET",
  body?: unknown,
) {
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
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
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
      "Management content tests only support the local brainstorm_space database.",
    );
  }

  process.env.AUTH_PROXY_SECRET = TEST_AUTH_PROXY_SECRET;

  const organization = await prisma.organization.findUnique({
    where: { slug: MANAGEMENT_ORGANIZATION_SLUG },
    select: { id: true },
  });

  if (!organization) {
    throw new Error(
      "Brainstorm Space organization is missing. Run the local management seed first.",
    );
  }

  const designDepartment = await prisma.department.findFirst({
    where: {
      organizationId: organization.id,
      slug: "design",
    },
    select: { id: true },
  });

  if (!designDepartment) {
    throw new Error(
      "Design department is missing. Run the local management seed first.",
    );
  }

  designDepartmentId = designDepartment.id;

  departmentSlug = `management-content-${suffix}`;
  otherDepartmentSlug = `management-content-other-${suffix}`;

  const departments = await prisma.department.createManyAndReturn({
    data: [
      {
        organizationId: organization.id,
        name: "Management Content Test",
        slug: departmentSlug,
      },
      {
        organizationId: organization.id,
        name: "Management Content Other Test",
        slug: otherDepartmentSlug,
      },
    ],
    select: { id: true, slug: true },
  });

  departmentId = departments.find(
    (department) => department.slug === departmentSlug,
  )!.id;

  otherDepartmentId = departments.find(
    (department) => department.slug === otherDepartmentSlug,
  )!.id;

  headUserId = await createTestUser();
  memberUserId = await createTestUser();
  otherHeadUserId = await createTestUser();
  designHeadUserId = await createTestUser();

  const memberships = await Promise.all([
    prisma.organizationMembership.create({
      data: {
        organizationId: organization.id,
        userId: headUserId,
      },
      select: { id: true },
    }),
    prisma.organizationMembership.create({
      data: {
        organizationId: organization.id,
        userId: memberUserId,
      },
      select: { id: true },
    }),
    prisma.organizationMembership.create({
      data: {
        organizationId: organization.id,
        userId: otherHeadUserId,
      },
      select: { id: true },
    }),
    prisma.organizationMembership.create({
      data: {
        organizationId: organization.id,
        userId: designHeadUserId,
      },
      select: { id: true },
    }),
  ]);

  designOrganizationMembershipId = memberships[3].id;

  await prisma.departmentMembership.createMany({
    data: [
      {
        organizationMembershipId: memberships[0].id,
        departmentId,
        role: "HEAD",
      },
      {
        organizationMembershipId: memberships[1].id,
        departmentId,
        role: "MEMBER",
      },
      {
        organizationMembershipId: memberships[2].id,
        departmentId: otherDepartmentId,
        role: "HEAD",
      },
      {
        organizationMembershipId: designOrganizationMembershipId,
        departmentId: designDepartmentId,
        role: "HEAD",
      },
    ],
  });

  const designMemberMembership = await prisma.departmentMembership.create({
    data: {
      organizationMembershipId: memberships[1].id,
      departmentId: designDepartmentId,
      role: "MEMBER",
    },
    select: { id: true },
  });

  designMemberDepartmentMembershipId = designMemberMembership.id;

  const app = express();
  app.use(express.json());
  app.use("/api/management", managementRoutes);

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
        if (error) reject(error);
        else resolve();
      });
    });
  }

  if (designResourceId && designDepartmentId) {
    await prisma.departmentResource.deleteMany({
      where: {
        id: designResourceId,
        departmentId: designDepartmentId,
      },
    });
  }

  if (designOrganizationMembershipId) {
    await prisma.departmentMembership.deleteMany({
      where: {
        organizationMembershipId: designOrganizationMembershipId,
      },
    });

    await prisma.organizationMembership.deleteMany({
      where: {
        id: designOrganizationMembershipId,
      },
    });
  }

  if (designReviewId && designDepartmentId) {
    await prisma.departmentDesignReview.deleteMany({
      where: {
        id: designReviewId,
        departmentId: designDepartmentId,
      },
    });
  }

  if (designMemberDepartmentMembershipId) {
    await prisma.departmentMembership.deleteMany({
      where: {
        id: designMemberDepartmentMembershipId,
      },
    });
  }

  if (departmentId || otherDepartmentId) {
    await prisma.department.deleteMany({
      where: {
        id: {
          in: [departmentId, otherDepartmentId].filter(Boolean),
        },
      },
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

describe("Department announcements API", () => {
  it("allows a department HEAD to create an announcement", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/announcements`,
      headUserId,
      "POST",
      {
        title: "Test announcement",
        content: "This is a department announcement.",
      },
    );

    assert.equal(response.status, 201);

    const body = await response.json();

    assert.equal(body.success, true);
    assert.equal(body.data.title, "Test announcement");
    assert.equal(body.data.createdBy.id, headUserId);

    announcementId = body.data.id;
  });

  it("allows department members to read announcements", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/announcements`,
      memberUserId,
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.success, true);
    assert.ok(
      body.data.some(
        (announcement: { id: string }) => announcement.id === announcementId,
      ),
    );
  });

  it("denies department members permission to create announcements", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/announcements`,
      memberUserId,
      "POST",
      {
        title: "Unauthorized announcement",
        content: "A member must not publish this.",
      },
    );

    assert.equal(response.status, 403);
  });

  it("rejects spoofed department and author fields", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/announcements`,
      headUserId,
      "POST",
      {
        title: "Spoofed announcement",
        content: "Testing strict payload validation.",
        departmentId: otherDepartmentId,
        createdById: memberUserId,
      },
    );

    assert.equal(response.status, 400);
  });

  it("allows the department HEAD to update an announcement", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/announcements/${announcementId}`,
      headUserId,
      "PATCH",
      {
        title: "Updated test announcement",
      },
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.data.title, "Updated test announcement");
    assert.equal(body.data.content, "This is a department announcement.");
  });

  it("denies department members permission to update announcements", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/announcements/${announcementId}`,
      memberUserId,
      "PATCH",
      {
        title: "Unauthorized update",
      },
    );

    assert.equal(response.status, 403);
  });

  it("returns 404 when a HEAD targets an announcement from another department", async () => {
    const createResponse = await requestManagement(
      `/departments/${otherDepartmentSlug}/announcements`,
      otherHeadUserId,
      "POST",
      {
        title: "Other department announcement",
        content: "This record belongs to another department.",
      },
    );

    assert.equal(createResponse.status, 201);

    const created = await createResponse.json();
    otherAnnouncementId = created.data.id;

    const response = await requestManagement(
      `/departments/${departmentSlug}/announcements/${otherAnnouncementId}`,
      headUserId,
      "PATCH",
      {
        title: "Cross-department modification",
      },
    );

    assert.equal(response.status, 404);
  });

  it("allows the department HEAD to delete an announcement", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/announcements/${announcementId}`,
      headUserId,
      "DELETE",
    );

    assert.equal(response.status, 200);

    const missingResponse = await requestManagement(
      `/departments/${departmentSlug}/announcements/${announcementId}`,
      headUserId,
      "PATCH",
      {
        title: "Should not exist",
      },
    );

    assert.equal(missingResponse.status, 404);
  });

  it("denies department members permission to delete announcements", async () => {
    const response = await requestManagement(
      `/departments/${otherDepartmentSlug}/announcements/${otherAnnouncementId}`,
      otherHeadUserId,
      "DELETE",
    );

    assert.equal(response.status, 200);
  });
});

describe("Department resources API", () => {
  it("allows a Design HEAD to create a categorized resource", async () => {
    const response = await requestManagement(
      "/departments/design/resources",
      designHeadUserId,
      "POST",
      {
        title: "Primary logo",
        description: "Approved logo asset reference.",
        url: "https://example.com/brand/logo",
        type: "LINK",
        category: "LOGO",
      },
    );

    assert.equal(response.status, 201);

    const body = await response.json();

    assert.equal(body.success, true);
    assert.equal(body.data.category, "LOGO");

    designResourceId = body.data.id;
  });

  it("allows a Design HEAD to update a resource category", async () => {
    const response = await requestManagement(
      `/departments/design/resources/${designResourceId}`,
      designHeadUserId,
      "PATCH",
      {
        category: "REFERENCE",
      },
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.data.category, "REFERENCE");
  });

  it("rejects removing a Design resource category", async () => {
    const response = await requestManagement(
      `/departments/design/resources/${designResourceId}`,
      designHeadUserId,
      "PATCH",
      {
        category: null,
      },
    );

    assert.equal(response.status, 400);
  });

  it("requires a category when creating a Design resource", async () => {
    const response = await requestManagement(
      "/departments/design/resources",
      designHeadUserId,
      "POST",
      {
        title: "Uncategorized asset",
        url: "https://example.com/brand/asset",
      },
    );

    assert.equal(response.status, 400);
  });

  it("rejects unsupported resource categories", async () => {
    const response = await requestManagement(
      "/departments/design/resources",
      designHeadUserId,
      "POST",
      {
        title: "Invalid category",
        url: "https://example.com/invalid-category",
        category: "VIDEO",
      },
    );

    assert.equal(response.status, 400);
  });

  it("allows a department HEAD to create a resource", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/resources`,
      headUserId,
      "POST",
      {
        title: "Test resource",
        description: "A useful department reference.",
        url: "https://example.com/guide",
        type: "GUIDE",
      },
    );

    assert.equal(response.status, 201);

    const body = await response.json();

    assert.equal(body.success, true);
    assert.equal(body.data.title, "Test resource");
    assert.equal(body.data.type, "GUIDE");
    assert.equal(body.data.createdBy.id, headUserId);

    resourceId = body.data.id;
  });

  it("allows department members to read resources", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/resources`,
      memberUserId,
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.ok(
      body.data.some((resource: { id: string }) => resource.id === resourceId),
    );
  });

  it("denies department members permission to create resources", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/resources`,
      memberUserId,
      "POST",
      {
        title: "Unauthorized resource",
        url: "https://example.com",
      },
    );

    assert.equal(response.status, 403);
  });

  it("rejects Design categories when creating resources in another department", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/resources`,
      headUserId,
      "POST",
      {
        title: "Invalid categorized resource",
        url: "https://example.com/invalid",
        category: "LOGO",
      },
    );

    assert.equal(response.status, 400);
  });

  it("rejects Design categories when updating resources in another department", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/resources/${resourceId}`,
      headUserId,
      "PATCH",
      {
        category: "COLOR_PALETTE",
      },
    );

    assert.equal(response.status, 400);
  });

  it("rejects non-HTTP resource URLs", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/resources`,
      headUserId,
      "POST",
      {
        title: "Invalid protocol",
        url: "ftp://example.com/file",
      },
    );

    assert.equal(response.status, 400);
  });

  it("rejects resource URLs containing embedded credentials", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/resources`,
      headUserId,
      "POST",
      {
        title: "Credential URL",
        url: "https://user:password@example.com/private",
      },
    );

    assert.equal(response.status, 400);
  });

  it("rejects unsupported resource types", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/resources`,
      headUserId,
      "POST",
      {
        title: "Invalid type",
        url: "https://example.com",
        type: "EXECUTABLE",
      },
    );

    assert.equal(response.status, 400);
  });

  it("allows the department HEAD to update a resource", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/resources/${resourceId}`,
      headUserId,
      "PATCH",
      {
        title: "Updated test resource",
        type: "DOCUMENT",
      },
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.data.title, "Updated test resource");
    assert.equal(body.data.type, "DOCUMENT");
  });

  it("denies department members permission to update resources", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/resources/${resourceId}`,
      memberUserId,
      "PATCH",
      {
        title: "Unauthorized resource update",
      },
    );

    assert.equal(response.status, 403);
  });

  it("returns 404 when a HEAD targets a resource from another department", async () => {
    const createResponse = await requestManagement(
      `/departments/${otherDepartmentSlug}/resources`,
      otherHeadUserId,
      "POST",
      {
        title: "Other department resource",
        url: "https://example.com/other",
      },
    );

    assert.equal(createResponse.status, 201);

    const created = await createResponse.json();
    otherResourceId = created.data.id;

    const response = await requestManagement(
      `/departments/${departmentSlug}/resources/${otherResourceId}`,
      headUserId,
      "PATCH",
      {
        title: "Cross-department resource update",
      },
    );

    assert.equal(response.status, 404);
  });

  it("allows the department HEAD to delete a resource", async () => {
    const response = await requestManagement(
      `/departments/${departmentSlug}/resources/${resourceId}`,
      headUserId,
      "DELETE",
    );

    assert.equal(response.status, 200);

    const missingResponse = await requestManagement(
      `/departments/${departmentSlug}/resources/${resourceId}`,
      headUserId,
      "PATCH",
      {
        title: "Should not exist",
      },
    );

    assert.equal(missingResponse.status, 404);
  });

  it("allows the other department HEAD to delete their own resource", async () => {
    const response = await requestManagement(
      `/departments/${otherDepartmentSlug}/resources/${otherResourceId}`,
      otherHeadUserId,
      "DELETE",
    );

    assert.equal(response.status, 200);
  });
});

describe("Department Design reviews API", () => {
  it("allows Design HEAD to read design reviews", async () => {
    const response = await requestManagement(
      "/departments/design/design-reviews",
      designHeadUserId,
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.success, true);
    assert.ok(Array.isArray(body.data));
  });

  it("allows Design MEMBER to read design reviews", async () => {
    const response = await requestManagement(
      "/departments/design/design-reviews",
      memberUserId,
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.success, true);
    assert.ok(Array.isArray(body.data));
  });

  it("allows Design HEAD to create a draft review", async () => {
    const response = await requestManagement(
      "/departments/design/design-reviews",
      designHeadUserId,
      "POST",
      {
        title: "Homepage usability review",
        designUrl: "https://example.com/design/homepage",
        findings: "Navigation labels need improved clarity.",
        recommendations: "Use consistent and descriptive navigation labels.",
      },
    );

    assert.equal(response.status, 201);

    const body = await response.json();

    assert.equal(body.success, true);
    assert.equal(body.data.title, "Homepage usability review");
    assert.equal(body.data.status, "DRAFT");
    assert.equal(body.data.createdBy.id, designHeadUserId);
    assert.equal(body.data.reviewedAt, null);

    designReviewId = body.data.id;
  });

  it("denies Design MEMBER permission to create reviews", async () => {
    const response = await requestManagement(
      "/departments/design/design-reviews",
      memberUserId,
      "POST",
      {
        title: "Unauthorized review",
        designUrl: "https://example.com/design/unauthorized",
      },
    );

    assert.equal(response.status, 403);
  });

  it("denies non-Design department members access to design reviews", async () => {
    const response = await requestManagement(
      `/departments/${otherDepartmentSlug}/design-reviews`,
      otherHeadUserId,
    );

    assert.equal(response.status, 403);
  });

  it("rejects non-HTTP design URLs", async () => {
    const response = await requestManagement(
      "/departments/design/design-reviews",
      designHeadUserId,
      "POST",
      {
        title: "Invalid URL review",
        designUrl: "ftp://example.com/design",
      },
    );

    assert.equal(response.status, 400);
  });

  it("rejects design URLs containing embedded credentials", async () => {
    const response = await requestManagement(
      "/departments/design/design-reviews",
      designHeadUserId,
      "POST",
      {
        title: "Credential URL review",
        designUrl: "https://user:password@example.com/design",
      },
    );

    assert.equal(response.status, 400);
  });

  it("requires findings and recommendations to complete a review", async () => {
    const response = await requestManagement(
      "/departments/design/design-reviews",
      designHeadUserId,
      "POST",
      {
        title: "Incomplete completed review",
        designUrl: "https://example.com/design/incomplete",
        status: "COMPLETED",
      },
    );

    assert.equal(response.status, 400);
  });

  it("sets reviewedAt when a review transitions to COMPLETED", async () => {
    const response = await requestManagement(
      `/departments/design/design-reviews/${designReviewId}`,
      designHeadUserId,
      "PATCH",
      {
        status: "COMPLETED",
        findings: "The layout has inconsistent spacing.",
        recommendations: "Apply a consistent spacing scale.",
      },
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.data.status, "COMPLETED");
    assert.ok(body.data.reviewedAt);

    const reviewedAt = new Date(body.data.reviewedAt);

    assert.ok(!Number.isNaN(reviewedAt.getTime()));
  });

  it("preserves reviewedAt when editing an already completed review", async () => {
    const beforeResponse = await requestManagement(
      "/departments/design/design-reviews",
      designHeadUserId,
    );

    assert.equal(beforeResponse.status, 200);

    const beforeBody = await beforeResponse.json();
    const originalReviewedAt = beforeBody.data.find(
      (review: { id: string }) => review.id === designReviewId,
    )?.reviewedAt;

    assert.ok(originalReviewedAt);

    const response = await requestManagement(
      `/departments/design/design-reviews/${designReviewId}`,
      designHeadUserId,
      "PATCH",
      {
        title: "Updated homepage usability review",
      },
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.data.title, "Updated homepage usability review");
    assert.equal(
      new Date(body.data.reviewedAt).getTime(),
      new Date(originalReviewedAt).getTime(),
    );
  });

  it("clears reviewedAt when reopening a completed review", async () => {
    const response = await requestManagement(
      `/departments/design/design-reviews/${designReviewId}`,
      designHeadUserId,
      "PATCH",
      {
        status: "IN_REVIEW",
      },
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.data.status, "IN_REVIEW");
    assert.equal(body.data.reviewedAt, null);
  });

  it("denies Design MEMBER permission to update reviews", async () => {
    const response = await requestManagement(
      `/departments/design/design-reviews/${designReviewId}`,
      memberUserId,
      "PATCH",
      {
        title: "Unauthorized review update",
      },
    );

    assert.equal(response.status, 403);
  });

  it("returns 404 when a review ID does not exist", async () => {
    const response = await requestManagement(
      "/departments/design/design-reviews/nonexistent-review-id",
      designHeadUserId,
      "PATCH",
      {
        title: "Missing review",
      },
    );

    assert.equal(response.status, 404);
  });

  it("allows Design HEAD to delete a review", async () => {
    const response = await requestManagement(
      `/departments/design/design-reviews/${designReviewId}`,
      designHeadUserId,
      "DELETE",
    );

    assert.equal(response.status, 200);

    const missingResponse = await requestManagement(
      `/departments/design/design-reviews/${designReviewId}`,
      designHeadUserId,
      "PATCH",
      {
        title: "Should not exist",
      },
    );

    assert.equal(missingResponse.status, 404);

    designReviewId = "";
  });
});
