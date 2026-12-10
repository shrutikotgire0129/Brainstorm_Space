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
const TEST_AUTH_PROXY_SECRET = `management-marketing-test-${suffix}`;
const originalAuthProxySecret = process.env.AUTH_PROXY_SECRET;

const sessionTokens = new Map<string, string>();

const createdUserIds: string[] = [];
const createdSessionIds: string[] = [];
const createdOrganizationMembershipIds: string[] = [];
const createdDepartmentMembershipIds: string[] = [];
const createdCampaignIds: string[] = [];
const createdContentEntryIds: string[] = [];
const createdLeadIds: string[] = [];

let organizationId = "";
let marketingDepartmentId = "";
let designDepartmentId = "";

let headUserId = "";
let memberUserId = "";
let designHeadUserId = "";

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

async function createTestUser(): Promise<string> {
  const user = await prisma.user.create({
    data: {
      name: "Management Marketing Test",
      email: `management-marketing-${randomUUID()}@test.invalid`,
      passwordHash: "test-password-hash",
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

async function createDepartmentMembership(
  userId: string,
  departmentId: string,
  role: "HEAD" | "MEMBER",
): Promise<void> {
  const organizationMembership = await prisma.organizationMembership.create({
    data: {
      userId,
      organizationId,
      status: "ACTIVE",
    },
    select: {
      id: true,
    },
  });

  createdOrganizationMembershipIds.push(organizationMembership.id);

  const departmentMembership = await prisma.departmentMembership.create({
    data: {
      organizationMembershipId: organizationMembership.id,
      departmentId,
      role,
      status: "ACTIVE",
    },
    select: {
      id: true,
    },
  });

  createdDepartmentMembershipIds.push(departmentMembership.id);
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
      "Management Marketing tests only support the local brainstorm_space database.",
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
      `Organization "${MANAGEMENT_ORGANIZATION_SLUG}" must exist before running Management Marketing tests.`,
    );
  }

  organizationId = organization.id;

  const marketingDepartment = await prisma.department.findFirst({
    where: {
      organizationId,
      slug: "marketing",
    },
    select: {
      id: true,
    },
  });

  if (!marketingDepartment) {
    throw new Error(
      "The Marketing department must exist before running Management Marketing tests.",
    );
  }

  marketingDepartmentId = marketingDepartment.id;

  const designDepartment = await prisma.department.findFirst({
    where: {
      organizationId,
      slug: "design",
    },
    select: {
      id: true,
    },
  });

  if (!designDepartment) {
    throw new Error(
      "The Design department must exist before running Management Marketing tests.",
    );
  }

  designDepartmentId = designDepartment.id;

  const existingMarketingHead = await prisma.departmentMembership.findFirst({
    where: {
      departmentId: marketingDepartmentId,
      role: "HEAD",
      status: "ACTIVE",
    },
    select: {
      organizationMembership: {
        select: {
          userId: true,
        },
      },
    },
  });

  if (existingMarketingHead) {
    headUserId = existingMarketingHead.organizationMembership.userId;
    await createTestSession(headUserId);
  } else {
    headUserId = await createTestUser();

    await createDepartmentMembership(headUserId, marketingDepartmentId, "HEAD");
  }

  memberUserId = await createTestUser();

  await createDepartmentMembership(
    memberUserId,
    marketingDepartmentId,
    "MEMBER",
  );

  designHeadUserId = await createTestUser();

  await createDepartmentMembership(
    designHeadUserId,
    designDepartmentId,
    "MEMBER",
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

  if (createdLeadIds.length > 0) {
    await prisma.departmentLead.deleteMany({
      where: {
        id: {
          in: createdLeadIds,
        },
      },
    });
  }

  if (createdContentEntryIds.length > 0) {
    await prisma.departmentContentEntry.deleteMany({
      where: {
        id: {
          in: createdContentEntryIds,
        },
      },
    });
  }

  if (createdCampaignIds.length > 0) {
    await prisma.departmentCampaign.deleteMany({
      where: {
        id: {
          in: createdCampaignIds,
        },
      },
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

  process.env.AUTH_PROXY_SECRET = originalAuthProxySecret;

  await prisma.$disconnect();
});

describe("Marketing department authorization", () => {
  it("allows a Marketing HEAD to read Marketing campaigns", async () => {
    const response = await requestManagement(
      "/departments/marketing/campaigns",
      headUserId,
    );

    assert.equal(response.status, 200);

    const body = await readJson(response);

    assert.equal(body.success, true);
    assert.ok(Array.isArray(body.data));
  });

  it("allows a Marketing MEMBER to read Marketing data", async () => {
    const response = await requestManagement(
      "/departments/marketing/campaigns",
      memberUserId,
    );

    assert.equal(response.status, 200);
  });

  it("denies a Marketing MEMBER permission to create campaigns", async () => {
    const response = await requestManagement(
      "/departments/marketing/campaigns",
      memberUserId,
      "POST",
      {
        name: `Member campaign ${suffix}`,
        objective: "Test objective",
        channel: "Email",
      },
    );

    assert.equal(response.status, 403);
  });

  it("denies a Design HEAD access to Marketing endpoints", async () => {
    const response = await requestManagement(
      "/departments/design/campaigns",
      designHeadUserId,
    );

    assert.equal(response.status, 403);
  });

  it("denies a Design HEAD access to Marketing analytics", async () => {
    const response = await requestManagement(
      "/departments/design/analytics",
      designHeadUserId,
    );

    assert.equal(response.status, 403);
  });
});

describe("Marketing campaigns API", () => {
  it("allows a Marketing HEAD to create a campaign", async () => {
    const response = await requestManagement(
      "/departments/marketing/campaigns",
      headUserId,
      "POST",
      {
        name: `Campaign ${suffix}`,
        objective: "Increase product awareness",
        channel: "Email",
        status: "DRAFT",
      },
    );

    assert.equal(response.status, 201);

    const body = await readJson(response);

    assert.equal(body.success, true);

    const campaign = body.data as Record<string, unknown>;

    assert.equal(campaign.name, `Campaign ${suffix}`);
    assert.equal(campaign.objective, "Increase product awareness");
    assert.equal(campaign.channel, "Email");
    assert.equal(campaign.status, "DRAFT");
    assert.equal(campaign.departmentId, marketingDepartmentId);

    assert.equal(typeof campaign.id, "string");

    createdCampaignIds.push(campaign.id as string);
  });

  it("rejects a campaign with an unsupported status", async () => {
    const response = await requestManagement(
      "/departments/marketing/campaigns",
      headUserId,
      "POST",
      {
        name: `Invalid campaign ${suffix}`,
        objective: "Test objective",
        channel: "Email",
        status: "RUNNING",
      },
    );

    assert.equal(response.status, 400);
  });

  it("rejects a campaign with an empty name", async () => {
    const response = await requestManagement(
      "/departments/marketing/campaigns",
      headUserId,
      "POST",
      {
        name: " ",
        objective: "Test objective",
        channel: "Email",
      },
    );

    assert.equal(response.status, 400);
  });

  it("rejects a campaign whose end date is before its start date", async () => {
    const response = await requestManagement(
      "/departments/marketing/campaigns",
      headUserId,
      "POST",
      {
        name: `Invalid date campaign ${suffix}`,
        objective: "Test objective",
        channel: "Email",
        startDate: "2026-12-20T00:00:00.000Z",
        endDate: "2026-12-10T00:00:00.000Z",
      },
    );

    assert.equal(response.status, 400);
  });

  it("rejects spoofed department and author fields", async () => {
    const response = await requestManagement(
      "/departments/marketing/campaigns",
      headUserId,
      "POST",
      {
        name: `Spoofed campaign ${suffix}`,
        objective: "Test objective",
        channel: "Email",
        departmentId: designDepartmentId,
        createdById: designHeadUserId,
      },
    );

    assert.equal(response.status, 400);
  });

  it("allows a Marketing HEAD to update a campaign", async () => {
    const createResponse = await requestManagement(
      "/departments/marketing/campaigns",
      headUserId,
      "POST",
      {
        name: `Update campaign ${suffix}`,
        objective: "Original objective",
        channel: "Email",
      },
    );

    assert.equal(createResponse.status, 201);

    const createBody = await readJson(createResponse);
    const campaign = createBody.data as Record<string, unknown>;
    const campaignId = campaign.id as string;

    createdCampaignIds.push(campaignId);

    const updateResponse = await requestManagement(
      `/departments/marketing/campaigns/${campaignId}`,
      headUserId,
      "PATCH",
      {
        objective: "Updated objective",
        status: "ACTIVE",
      },
    );

    assert.equal(updateResponse.status, 200);

    const updateBody = await readJson(updateResponse);
    const updatedCampaign = updateBody.data as Record<string, unknown>;

    assert.equal(updatedCampaign.objective, "Updated objective");
    assert.equal(updatedCampaign.status, "ACTIVE");
  });

  it("denies a Marketing MEMBER permission to update a campaign", async () => {
    const createResponse = await requestManagement(
      "/departments/marketing/campaigns",
      headUserId,
      "POST",
      {
        name: `Member update campaign ${suffix}`,
        objective: "Test objective",
        channel: "Email",
      },
    );

    assert.equal(createResponse.status, 201);

    const createBody = await readJson(createResponse);
    const campaign = createBody.data as Record<string, unknown>;
    const campaignId = campaign.id as string;

    createdCampaignIds.push(campaignId);

    const response = await requestManagement(
      `/departments/marketing/campaigns/${campaignId}`,
      memberUserId,
      "PATCH",
      {
        status: "PAUSED",
      },
    );

    assert.equal(response.status, 403);
  });

  it("returns 404 when a campaign ID does not exist", async () => {
    const response = await requestManagement(
      `/departments/marketing/campaigns/${randomUUID()}`,
      headUserId,
      "PATCH",
      {
        status: "PAUSED",
      },
    );

    assert.equal(response.status, 404);
  });

  it("allows a Marketing HEAD to delete a campaign", async () => {
    const createResponse = await requestManagement(
      "/departments/marketing/campaigns",
      headUserId,
      "POST",
      {
        name: `Delete campaign ${suffix}`,
        objective: "Test objective",
        channel: "Email",
      },
    );

    assert.equal(createResponse.status, 201);

    const createBody = await readJson(createResponse);
    const campaign = createBody.data as Record<string, unknown>;
    const campaignId = campaign.id as string;

    const deleteResponse = await requestManagement(
      `/departments/marketing/campaigns/${campaignId}`,
      headUserId,
      "DELETE",
    );

    assert.equal(deleteResponse.status, 200);

    const index = createdCampaignIds.indexOf(campaignId);

    if (index >= 0) {
      createdCampaignIds.splice(index, 1);
    }
  });

  it("denies a Marketing MEMBER permission to delete campaigns", async () => {
    const createResponse = await requestManagement(
      "/departments/marketing/campaigns",
      headUserId,
      "POST",
      {
        name: `Member delete campaign ${suffix}`,
        objective: "Test objective",
        channel: "Email",
      },
    );

    assert.equal(createResponse.status, 201);

    const createBody = await readJson(createResponse);
    const campaign = createBody.data as Record<string, unknown>;
    const campaignId = campaign.id as string;

    createdCampaignIds.push(campaignId);

    const response = await requestManagement(
      `/departments/marketing/campaigns/${campaignId}`,
      memberUserId,
      "DELETE",
    );

    assert.equal(response.status, 403);
  });
});

describe("Marketing content calendar API", () => {
  it("allows a Marketing HEAD to create a content entry", async () => {
    const response = await requestManagement(
      "/departments/marketing/content",
      headUserId,
      "POST",
      {
        title: `Content ${suffix}`,
        channel: "Instagram",
        contentType: "Post",
        status: "IDEA",
      },
    );

    assert.equal(response.status, 201);

    const body = await readJson(response);
    const entry = body.data as Record<string, unknown>;

    assert.equal(body.success, true);
    assert.equal(entry.title, `Content ${suffix}`);
    assert.equal(entry.channel, "Instagram");
    assert.equal(entry.contentType, "Post");
    assert.equal(entry.status, "IDEA");

    createdContentEntryIds.push(entry.id as string);
  });

  it("rejects content with an unsupported status", async () => {
    const response = await requestManagement(
      "/departments/marketing/content",
      headUserId,
      "POST",
      {
        title: `Invalid content ${suffix}`,
        channel: "Instagram",
        contentType: "Post",
        status: "LIVE",
      },
    );

    assert.equal(response.status, 400);
  });

  it("rejects content with a missing title", async () => {
    const response = await requestManagement(
      "/departments/marketing/content",
      headUserId,
      "POST",
      {
        channel: "Instagram",
        contentType: "Post",
      },
    );

    assert.equal(response.status, 400);
  });

  it("allows a Marketing HEAD to update a content entry", async () => {
    const createResponse = await requestManagement(
      "/departments/marketing/content",
      headUserId,
      "POST",
      {
        title: `Update content ${suffix}`,
        channel: "Instagram",
        contentType: "Post",
      },
    );

    assert.equal(createResponse.status, 201);

    const createBody = await readJson(createResponse);
    const entry = createBody.data as Record<string, unknown>;
    const entryId = entry.id as string;

    createdContentEntryIds.push(entryId);

    const updateResponse = await requestManagement(
      `/departments/marketing/content/${entryId}`,
      headUserId,
      "PATCH",
      {
        status: "SCHEDULED",
      },
    );

    assert.equal(updateResponse.status, 200);

    const updateBody = await readJson(updateResponse);
    const updatedEntry = updateBody.data as Record<string, unknown>;

    assert.equal(updatedEntry.status, "SCHEDULED");
  });

  it("denies a Marketing MEMBER permission to create content", async () => {
    const response = await requestManagement(
      "/departments/marketing/content",
      memberUserId,
      "POST",
      {
        title: `Member content ${suffix}`,
        channel: "Instagram",
        contentType: "Post",
      },
    );

    assert.equal(response.status, 403);
  });

  it("denies a Marketing MEMBER permission to update content", async () => {
    const createResponse = await requestManagement(
      "/departments/marketing/content",
      headUserId,
      "POST",
      {
        title: `Member update content ${suffix}`,
        channel: "Instagram",
        contentType: "Post",
      },
    );

    assert.equal(createResponse.status, 201);

    const createBody = await readJson(createResponse);
    const entry = createBody.data as Record<string, unknown>;
    const entryId = entry.id as string;

    createdContentEntryIds.push(entryId);

    const response = await requestManagement(
      `/departments/marketing/content/${entryId}`,
      memberUserId,
      "PATCH",
      {
        status: "IN_REVIEW",
      },
    );

    assert.equal(response.status, 403);
  });

  it("allows a Marketing HEAD to delete a content entry", async () => {
    const createResponse = await requestManagement(
      "/departments/marketing/content",
      headUserId,
      "POST",
      {
        title: `Delete content ${suffix}`,
        channel: "Instagram",
        contentType: "Post",
      },
    );

    assert.equal(createResponse.status, 201);

    const createBody = await readJson(createResponse);
    const entry = createBody.data as Record<string, unknown>;
    const entryId = entry.id as string;

    const deleteResponse = await requestManagement(
      `/departments/marketing/content/${entryId}`,
      headUserId,
      "DELETE",
    );

    assert.equal(deleteResponse.status, 200);

    const index = createdContentEntryIds.indexOf(entryId);

    if (index >= 0) {
      createdContentEntryIds.splice(index, 1);
    }
  });
});

describe("Marketing leads API", () => {
  it("allows a Marketing HEAD to create a lead", async () => {
    const response = await requestManagement(
      "/departments/marketing/leads",
      headUserId,
      "POST",
      {
        contactName: `Lead ${suffix}`,
        email: `lead-${suffix}@test.invalid`,
        company: "Test Company",
        source: "Website",
        status: "NEW",
      },
    );

    assert.equal(response.status, 201);

    const body = await readJson(response);
    const lead = body.data as Record<string, unknown>;

    assert.equal(body.success, true);
    assert.equal(lead.contactName, `Lead ${suffix}`);
    assert.equal(lead.email, `lead-${suffix}@test.invalid`);
    assert.equal(lead.company, "Test Company");
    assert.equal(lead.source, "Website");
    assert.equal(lead.status, "NEW");

    createdLeadIds.push(lead.id as string);
  });

  it("rejects a lead with an invalid email address", async () => {
    const response = await requestManagement(
      "/departments/marketing/leads",
      headUserId,
      "POST",
      {
        contactName: `Invalid lead ${suffix}`,
        email: "not-an-email",
        source: "Website",
      },
    );

    assert.equal(response.status, 400);
  });

  it("rejects a lead with an unsupported status", async () => {
    const response = await requestManagement(
      "/departments/marketing/leads",
      headUserId,
      "POST",
      {
        contactName: `Invalid status lead ${suffix}`,
        source: "Website",
        status: "PENDING",
      },
    );

    assert.equal(response.status, 400);
  });

  it("allows a Marketing HEAD to update a lead", async () => {
    const createResponse = await requestManagement(
      "/departments/marketing/leads",
      headUserId,
      "POST",
      {
        contactName: `Update lead ${suffix}`,
        email: `update-${suffix}@test.invalid`,
        source: "Referral",
      },
    );

    assert.equal(createResponse.status, 201);

    const createBody = await readJson(createResponse);
    const lead = createBody.data as Record<string, unknown>;
    const leadId = lead.id as string;

    createdLeadIds.push(leadId);

    const updateResponse = await requestManagement(
      `/departments/marketing/leads/${leadId}`,
      headUserId,
      "PATCH",
      {
        status: "QUALIFIED",
        company: "Updated Company",
      },
    );

    assert.equal(updateResponse.status, 200);

    const updateBody = await readJson(updateResponse);
    const updatedLead = updateBody.data as Record<string, unknown>;

    assert.equal(updatedLead.status, "QUALIFIED");
    assert.equal(updatedLead.company, "Updated Company");
  });

  it("denies a Marketing MEMBER permission to create leads", async () => {
    const response = await requestManagement(
      "/departments/marketing/leads",
      memberUserId,
      "POST",
      {
        contactName: `Member lead ${suffix}`,
        source: "Website",
      },
    );

    assert.equal(response.status, 403);
  });

  it("denies a Marketing MEMBER permission to update leads", async () => {
    const createResponse = await requestManagement(
      "/departments/marketing/leads",
      headUserId,
      "POST",
      {
        contactName: `Member update lead ${suffix}`,
        source: "Website",
      },
    );

    assert.equal(createResponse.status, 201);

    const createBody = await readJson(createResponse);
    const lead = createBody.data as Record<string, unknown>;
    const leadId = lead.id as string;

    createdLeadIds.push(leadId);

    const response = await requestManagement(
      `/departments/marketing/leads/${leadId}`,
      memberUserId,
      "PATCH",
      {
        status: "CONTACTED",
      },
    );

    assert.equal(response.status, 403);
  });

  it("allows a Marketing HEAD to delete a lead", async () => {
    const createResponse = await requestManagement(
      "/departments/marketing/leads",
      headUserId,
      "POST",
      {
        contactName: `Delete lead ${suffix}`,
        source: "Website",
      },
    );

    assert.equal(createResponse.status, 201);

    const createBody = await readJson(createResponse);
    const lead = createBody.data as Record<string, unknown>;
    const leadId = lead.id as string;

    const deleteResponse = await requestManagement(
      `/departments/marketing/leads/${leadId}`,
      headUserId,
      "DELETE",
    );

    assert.equal(deleteResponse.status, 200);

    const index = createdLeadIds.indexOf(leadId);

    if (index >= 0) {
      createdLeadIds.splice(index, 1);
    }
  });
});

describe("Marketing analytics API", () => {
  it("allows a Marketing HEAD to retrieve analytics", async () => {
    const response = await requestManagement(
      "/departments/marketing/analytics",
      headUserId,
    );

    assert.equal(response.status, 200);

    const body = await readJson(response);

    assert.equal(body.success, true);
    assert.ok(body.data);
  });

  it("allows a Marketing MEMBER to read analytics", async () => {
    const response = await requestManagement(
      "/departments/marketing/analytics",
      memberUserId,
    );

    assert.equal(response.status, 200);
  });

  it("denies analytics access to a user without Marketing membership", async () => {
    const response = await requestManagement(
      "/departments/marketing/analytics",
      designHeadUserId,
    );

    assert.equal(response.status, 403);
  });
});
