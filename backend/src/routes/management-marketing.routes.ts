import { Router, type Request, type RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireRequestedDepartmentMembership } from "../middleware/management-auth";

const router = Router({ mergeParams: true });

const campaignStatuses = ["DRAFT", "ACTIVE", "PAUSED", "COMPLETED"] as const;
const contentStatuses = [
  "IDEA",
  "DRAFT",
  "IN_REVIEW",
  "SCHEDULED",
  "PUBLISHED",
] as const;
const leadStatuses = [
  "NEW",
  "CONTACTED",
  "QUALIFIED",
  "CONVERTED",
  "LOST",
] as const;

const requiredText = (max: number) => z.string().trim().min(1).max(max);

const optionalDate = z.coerce.date().nullable().optional();

const campaignFields = {
  name: requiredText(120),
  objective: requiredText(1000),
  channel: requiredText(80),
  startDate: optionalDate,
  endDate: optionalDate,
  status: z.enum(campaignStatuses).default("DRAFT"),
};

const campaignCreateSchema = z
  .object(campaignFields)
  .strict()
  .superRefine((value, context) => {
    if (value.startDate && value.endDate && value.startDate > value.endDate) {
      context.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "End date must be on or after the start date.",
      });
    }
  });

const campaignUpdateSchema = z
  .object(campaignFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided.",
  });

const contentFields = {
  title: requiredText(160),
  channel: requiredText(80),
  contentType: requiredText(80),
  plannedDate: optionalDate,
  status: z.enum(contentStatuses).default("IDEA"),
};

const contentCreateSchema = z.object(contentFields).strict();

const contentUpdateSchema = z
  .object(contentFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided.",
  });

const leadFields = {
  contactName: requiredText(120),
  email: z.string().trim().email().max(254).nullable().optional(),
  company: z.string().trim().max(160).nullable().optional(),
  source: requiredText(100),
  status: z.enum(leadStatuses).default("NEW"),
};

const leadCreateSchema = z.object(leadFields).strict();

const leadUpdateSchema = z
  .object(leadFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided.",
  });

const requireMarketingDepartment: RequestHandler = (req, res, next) => {
  if (req.managementDepartment?.departmentSlug !== "marketing") {
    res.status(403).json({
      success: false,
      error: "This endpoint is only available to the Marketing department.",
    });
    return;
  }

  next();
};

const requireHead: RequestHandler = (req, res, next) => {
  if (req.managementDepartment?.role !== "HEAD") {
    res.status(403).json({
      success: false,
      error: "Only the department HEAD can perform this action.",
    });
    return;
  }

  next();
};

function getDepartmentId(req: Request): string | null {
  const departmentId = req.managementDepartment?.departmentId;

  return typeof departmentId === "string" && departmentId.length > 0
    ? departmentId
    : null;
}

function getRouteParam(req: Request, name: string): string | null {
  const value = req.params[name];

  return typeof value === "string" && value.length > 0 ? value : null;
}

function getDepartmentOrRespond(
  req: Request,
  res: Parameters<RequestHandler>[1],
) {
  const departmentId = getDepartmentId(req);

  if (!departmentId) {
    res.status(403).json({
      success: false,
      error: "An active department membership is required.",
    });
    return null;
  }

  return departmentId;
}

function sendValidationError(
  res: Parameters<RequestHandler>[1],
  error: z.ZodError,
) {
  return res.status(400).json({
    success: false,
    error: "Validation failed.",
    details: error.flatten(),
  });
}

function sendNotFound(res: Parameters<RequestHandler>[1], item: string) {
  return res.status(404).json({
    success: false,
    error: `${item} not found.`,
  });
}

// All routes require an active department membership and Marketing access.
router.use(requireRequestedDepartmentMembership);

router.use(
  ["/campaigns", "/content", "/leads", "/analytics"],
  requireMarketingDepartment,
);

// -----------------------------------------------------------------------------
// Campaigns
// -----------------------------------------------------------------------------

router.get("/campaigns", async (req, res) => {
  const departmentId = getDepartmentOrRespond(req, res);
  if (!departmentId) return;

  const campaigns = await prisma.departmentCampaign.findMany({
    where: { departmentId },
    orderBy: [{ updatedAt: "desc" }],
  });

  return res.json({ success: true, data: campaigns });
});

router.post("/campaigns", requireHead, async (req, res) => {
  const departmentId = getDepartmentOrRespond(req, res);
  if (!departmentId) return;

  const parsed = campaignCreateSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);

  const campaign = await prisma.departmentCampaign.create({
    data: {
      ...parsed.data,
      departmentId,
    },
  });

  return res.status(201).json({ success: true, data: campaign });
});

router.patch("/campaigns/:campaignId", requireHead, async (req, res) => {
  const departmentId = getDepartmentOrRespond(req, res);
  if (!departmentId) return;

  const parsed = campaignUpdateSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);

  const existing = await prisma.departmentCampaign.findFirst({
    where: {
      id: getRouteParam(req, "campaignId") ?? "",
      departmentId,
    },
  });

  if (!existing) return sendNotFound(res, "Campaign");

  const nextStartDate =
    parsed.data.startDate === undefined
      ? existing.startDate
      : parsed.data.startDate;

  const nextEndDate =
    parsed.data.endDate === undefined ? existing.endDate : parsed.data.endDate;

  if (nextStartDate && nextEndDate && nextStartDate > nextEndDate) {
    return res.status(400).json({
      success: false,
      error: "End date must be on or after the start date.",
    });
  }

  const campaign = await prisma.departmentCampaign.update({
    where: { id: existing.id },
    data: parsed.data,
  });

  return res.json({ success: true, data: campaign });
});

router.delete("/campaigns/:campaignId", requireHead, async (req, res) => {
  const departmentId = getDepartmentOrRespond(req, res);
  if (!departmentId) return;

  const existing = await prisma.departmentCampaign.findFirst({
    where: {
      id: getRouteParam(req, "campaignId") ?? "",
      departmentId,
    },
    select: { id: true },
  });

  if (!existing) return sendNotFound(res, "Campaign");

  await prisma.departmentCampaign.delete({
    where: { id: existing.id },
  });

  return res.json({ success: true });
});

// -----------------------------------------------------------------------------
// Content calendar
// -----------------------------------------------------------------------------

router.get("/content", async (req, res) => {
  const departmentId = getDepartmentOrRespond(req, res);
  if (!departmentId) return;

  const entries = await prisma.departmentContentEntry.findMany({
    where: { departmentId },
    orderBy: [{ plannedDate: "asc" }, { updatedAt: "desc" }],
  });

  return res.json({ success: true, data: entries });
});

router.post("/content", requireHead, async (req, res) => {
  const departmentId = getDepartmentOrRespond(req, res);
  if (!departmentId) return;

  const parsed = contentCreateSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);

  const entry = await prisma.departmentContentEntry.create({
    data: {
      ...parsed.data,
      departmentId,
    },
  });

  return res.status(201).json({ success: true, data: entry });
});

router.patch("/content/:entryId", requireHead, async (req, res) => {
  const departmentId = getDepartmentOrRespond(req, res);
  if (!departmentId) return;

  const parsed = contentUpdateSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);

  const existing = await prisma.departmentContentEntry.findFirst({
    where: {
      id: getRouteParam(req, "entryId") ?? "",
      departmentId,
    },
    select: { id: true },
  });

  if (!existing) return sendNotFound(res, "Content entry");

  const entry = await prisma.departmentContentEntry.update({
    where: { id: existing.id },
    data: parsed.data,
  });

  return res.json({ success: true, data: entry });
});

router.delete("/content/:entryId", requireHead, async (req, res) => {
  const departmentId = getDepartmentOrRespond(req, res);
  if (!departmentId) return;

  const existing = await prisma.departmentContentEntry.findFirst({
    where: {
      id: getRouteParam(req, "entryId") ?? "",
      departmentId,
    },
    select: { id: true },
  });

  if (!existing) return sendNotFound(res, "Content entry");

  await prisma.departmentContentEntry.delete({
    where: { id: existing.id },
  });

  return res.json({ success: true });
});

// -----------------------------------------------------------------------------
// Leads
// -----------------------------------------------------------------------------

router.get("/leads", async (req, res) => {
  const departmentId = getDepartmentOrRespond(req, res);
  if (!departmentId) return;

  const leads = await prisma.departmentLead.findMany({
    where: { departmentId },
    orderBy: [{ updatedAt: "desc" }],
  });

  return res.json({ success: true, data: leads });
});

router.post("/leads", requireHead, async (req, res) => {
  const departmentId = getDepartmentOrRespond(req, res);
  if (!departmentId) return;

  const parsed = leadCreateSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);

  const lead = await prisma.departmentLead.create({
    data: {
      ...parsed.data,
      departmentId,
    },
  });

  return res.status(201).json({ success: true, data: lead });
});

router.patch("/leads/:leadId", requireHead, async (req, res) => {
  const departmentId = getDepartmentOrRespond(req, res);
  if (!departmentId) return;

  const parsed = leadUpdateSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);

  const existing = await prisma.departmentLead.findFirst({
    where: {
      id: getRouteParam(req, "leadId") ?? "",
      departmentId,
    },
    select: { id: true },
  });

  if (!existing) return sendNotFound(res, "Lead");

  const lead = await prisma.departmentLead.update({
    where: { id: existing.id },
    data: parsed.data,
  });

  return res.json({ success: true, data: lead });
});

router.delete("/leads/:leadId", requireHead, async (req, res) => {
  const departmentId = getDepartmentOrRespond(req, res);
  if (!departmentId) return;

  const existing = await prisma.departmentLead.findFirst({
    where: {
      id: getRouteParam(req, "leadId") ?? "",
      departmentId,
    },
    select: { id: true },
  });

  if (!existing) return sendNotFound(res, "Lead");

  await prisma.departmentLead.delete({
    where: { id: existing.id },
  });

  return res.json({ success: true });
});

// -----------------------------------------------------------------------------
// Internal analytics
// -----------------------------------------------------------------------------

router.get("/analytics", async (req, res) => {
  const departmentId = getDepartmentOrRespond(req, res);
  if (!departmentId) return;

  const [
    campaignTotal,
    campaignActive,
    contentCounts,
    leadCounts,
    recentCampaigns,
    recentContent,
    recentLeads,
  ] = await Promise.all([
    prisma.departmentCampaign.count({
      where: { departmentId },
    }),

    prisma.departmentCampaign.count({
      where: { departmentId, status: "ACTIVE" },
    }),

    Promise.all(
      contentStatuses.map(async (status) => ({
        status,
        count: await prisma.departmentContentEntry.count({
          where: { departmentId, status },
        }),
      })),
    ),

    Promise.all(
      leadStatuses.map(async (status) => ({
        status,
        count: await prisma.departmentLead.count({
          where: { departmentId, status },
        }),
      })),
    ),

    prisma.departmentCampaign.findMany({
      where: { departmentId },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        name: true,
        status: true,
        createdAt: true,
      },
    }),

    prisma.departmentContentEntry.findMany({
      where: { departmentId },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        title: true,
        status: true,
        createdAt: true,
      },
    }),

    prisma.departmentLead.findMany({
      where: { departmentId },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        contactName: true,
        status: true,
        createdAt: true,
      },
    }),
  ]);

  const leadTotal = leadCounts.reduce((sum, item) => sum + item.count, 0);

  const convertedLeads =
    leadCounts.find((item) => item.status === "CONVERTED")?.count ?? 0;

  const recentActivity = [
    ...recentCampaigns.map((item) => ({
      id: item.id,
      type: "CAMPAIGN" as const,
      title: item.name,
      status: item.status,
      createdAt: item.createdAt,
    })),
    ...recentContent.map((item) => ({
      id: item.id,
      type: "CONTENT" as const,
      title: item.title,
      status: item.status,
      createdAt: item.createdAt,
    })),
    ...recentLeads.map((item) => ({
      id: item.id,
      type: "LEAD" as const,
      title: item.contactName,
      status: item.status,
      createdAt: item.createdAt,
    })),
  ]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, 10);

  return res.json({
    success: true,
    data: {
      campaigns: {
        total: campaignTotal,
        active: campaignActive,
      },
      contentByStatus: contentCounts,
      leadsByStatus: leadCounts,
      leadConversionRate:
        leadTotal === 0
          ? 0
          : Number(((convertedLeads / leadTotal) * 100).toFixed(2)),
      recentActivity,
    },
  });
});

export default router;
