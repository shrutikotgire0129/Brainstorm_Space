import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireRequestedDepartmentMembership } from "../middleware/management-auth";

const router = Router({ mergeParams: true });

const announcementCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    content: z.string().trim().min(1).max(10000),
  })
  .strict();

const announcementUpdateSchema = announcementCreateSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided.",
  });

const resourceCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(2000).optional(),
    url: z
      .string()
      .trim()
      .url()
      .max(2048)
      .refine(
        (value) => {
          try {
            const parsed = new URL(value);

            return (
              (parsed.protocol === "http:" || parsed.protocol === "https:") &&
              !parsed.username &&
              !parsed.password
            );
          } catch {
            return false;
          }
        },
        {
          message:
            "Resource URL must use HTTP or HTTPS without embedded credentials.",
        },
      ),
    type: z.enum(["DOCUMENT", "LINK", "GUIDE", "OTHER"]).default("LINK"),
    category: z
      .enum([
        "LOGO",
        "TYPOGRAPHY",
        "COLOR_PALETTE",
        "ICON",
        "TEMPLATE",
        "REFERENCE",
      ])
      .nullable()
      .optional(),
  })
  .strict();

const resourceUpdateSchema = resourceCreateSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided.",
  });

const designReviewCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    designUrl: z
      .string()
      .trim()
      .url()
      .max(2048)
      .refine(
        (value) => {
          try {
            const parsed = new URL(value);

            return (
              (parsed.protocol === "http:" || parsed.protocol === "https:") &&
              !parsed.username &&
              !parsed.password
            );
          } catch {
            return false;
          }
        },
        {
          message:
            "Design URL must use HTTP or HTTPS without embedded credentials.",
        },
      ),
    status: z.enum(["DRAFT", "IN_REVIEW", "COMPLETED"]).default("DRAFT"),
    findings: z.string().trim().max(10000).optional(),
    recommendations: z.string().trim().max(10000).optional(),
  })
  .strict();

const designReviewUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    designUrl: designReviewCreateSchema.shape.designUrl.optional(),
    status: z.enum(["DRAFT", "IN_REVIEW", "COMPLETED"]).optional(),
    findings: z.string().trim().max(10000).optional(),
    recommendations: z.string().trim().max(10000).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided.",
  });

const requireDesignDepartment: RequestHandler = (req, res, next) => {
  if (req.managementDepartment?.departmentSlug !== "design") {
    return res.status(403).json({
      success: false,
      message: "Design department access is required.",
    });
  }

  return next();
};

const idSchema = z.string().trim().min(1).max(128);

const requireHead: RequestHandler = (req, res, next) => {
  if (!req.managementDepartment || req.managementDepartment.role !== "HEAD") {
    return res.status(403).json({
      success: false,
      message: "Department head access required.",
    });
  }

  return next();
};

function getDepartmentId(req: Parameters<RequestHandler>[0]): string | null {
  return req.managementDepartment?.departmentId ?? null;
}

function getUserId(req: Parameters<RequestHandler>[0]): string | null {
  return req.managementUser?.id ?? null;
}

function validationError(res: Parameters<RequestHandler>[1], message: string) {
  return res.status(400).json({
    success: false,
    message,
  });
}

// All content routes require active membership in the requested department.
router.use(requireRequestedDepartmentMembership);

// ANNOUNCEMENTS

router.get("/announcements", async (req, res) => {
  const departmentId = getDepartmentId(req);

  if (!departmentId) {
    return res.status(403).json({
      success: false,
      message: "Department access is required.",
    });
  }

  try {
    const announcements = await prisma.departmentAnnouncement.findMany({
      where: { departmentId },
      select: {
        id: true,
        title: true,
        content: true,
        createdAt: true,
        updatedAt: true,
        createdBy: {
          select: { id: true, name: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return res.status(200).json({
      success: true,
      data: announcements,
    });
  } catch (error) {
    console.error("Department announcements retrieval error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load announcements.",
    });
  }
});

router.post("/announcements", requireHead, async (req, res) => {
  const departmentId = getDepartmentId(req);
  const userId = getUserId(req);

  if (!departmentId || !userId) {
    return res.status(403).json({
      success: false,
      message: "Department access is required.",
    });
  }

  const parsed = announcementCreateSchema.safeParse(req.body);

  if (!parsed.success) {
    return validationError(
      res,
      parsed.error.issues[0]?.message ?? "Invalid announcement.",
    );
  }

  try {
    const announcement = await prisma.departmentAnnouncement.create({
      data: {
        ...parsed.data,
        departmentId,
        createdById: userId,
      },
      select: {
        id: true,
        title: true,
        content: true,
        createdAt: true,
        updatedAt: true,
        createdBy: {
          select: { id: true, name: true },
        },
      },
    });

    return res.status(201).json({
      success: true,
      data: announcement,
    });
  } catch (error) {
    console.error("Department announcement creation error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create announcement.",
    });
  }
});

router.patch(
  "/announcements/:announcementId",
  requireHead,
  async (req, res) => {
    const departmentId = getDepartmentId(req);
    const parsedId = idSchema.safeParse(req.params.announcementId);
    const parsedBody = announcementUpdateSchema.safeParse(req.body);

    if (!departmentId) {
      return res.status(403).json({
        success: false,
        message: "Department access is required.",
      });
    }

    if (!parsedId.success) {
      return validationError(res, "Invalid announcement ID.");
    }

    if (!parsedBody.success) {
      return validationError(
        res,
        parsedBody.error.issues[0]?.message ?? "Invalid announcement.",
      );
    }

    try {
      const existing = await prisma.departmentAnnouncement.findFirst({
        where: {
          id: parsedId.data,
          departmentId,
        },
        select: { id: true },
      });

      if (!existing) {
        return res.status(404).json({
          success: false,
          message: "Announcement not found.",
        });
      }

      const announcement = await prisma.departmentAnnouncement.update({
        where: { id: existing.id },
        data: parsedBody.data,
        select: {
          id: true,
          title: true,
          content: true,
          createdAt: true,
          updatedAt: true,
          createdBy: {
            select: { id: true, name: true },
          },
        },
      });

      return res.status(200).json({
        success: true,
        data: announcement,
      });
    } catch (error) {
      console.error("Department announcement update error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to update announcement.",
      });
    }
  },
);

router.delete(
  "/announcements/:announcementId",
  requireHead,
  async (req, res) => {
    const departmentId = getDepartmentId(req);
    const parsedId = idSchema.safeParse(req.params.announcementId);

    if (!departmentId) {
      return res.status(403).json({
        success: false,
        message: "Department access is required.",
      });
    }

    if (!parsedId.success) {
      return validationError(res, "Invalid announcement ID.");
    }

    try {
      const result = await prisma.departmentAnnouncement.deleteMany({
        where: {
          id: parsedId.data,
          departmentId,
        },
      });

      if (result.count === 0) {
        return res.status(404).json({
          success: false,
          message: "Announcement not found.",
        });
      }

      return res.status(200).json({
        success: true,
        message: "Announcement deleted.",
      });
    } catch (error) {
      console.error("Department announcement deletion error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to delete announcement.",
      });
    }
  },
);

// RESOURCES

router.get("/resources", async (req, res) => {
  const departmentId = getDepartmentId(req);

  if (!departmentId) {
    return res.status(403).json({
      success: false,
      message: "Department access is required.",
    });
  }

  try {
    const resources = await prisma.departmentResource.findMany({
      where: { departmentId },
      select: {
        id: true,
        title: true,
        description: true,
        url: true,
        type: true,
        category: true,
        createdAt: true,
        updatedAt: true,
        createdBy: {
          select: { id: true, name: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return res.status(200).json({
      success: true,
      data: resources,
    });
  } catch (error) {
    console.error("Department resources retrieval error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load resources.",
    });
  }
});

router.post("/resources", requireHead, async (req, res) => {
  const departmentId = getDepartmentId(req);
  const userId = getUserId(req);

  if (!departmentId || !userId) {
    return res.status(403).json({
      success: false,
      message: "Department access is required.",
    });
  }

  const parsed = resourceCreateSchema.safeParse(req.body);

  if (!parsed.success) {
    return validationError(
      res,
      parsed.error.issues[0]?.message ?? "Invalid resource.",
    );
  }

  const isDesignDepartment =
    req.managementDepartment?.departmentSlug === "design";

  if (isDesignDepartment && !parsed.data.category) {
    return validationError(res, "A category is required for Design resources.");
  }

  if (!isDesignDepartment && parsed.data.category != null) {
    return validationError(
      res,
      "Resource categories are only available to the Design department.",
    );
  }

  try {
    const resource = await prisma.departmentResource.create({
      data: {
        ...parsed.data,
        departmentId,
        createdById: userId,
      },
      select: {
        id: true,
        title: true,
        description: true,
        url: true,
        type: true,
        createdAt: true,
        updatedAt: true,
        createdBy: {
          select: { id: true, name: true },
        },
        category: true,
      },
    });

    return res.status(201).json({
      success: true,
      data: resource,
    });
  } catch (error) {
    console.error("Department resource creation error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create resource.",
    });
  }
});

router.patch("/resources/:resourceId", requireHead, async (req, res) => {
  const departmentId = getDepartmentId(req);
  const parsedId = idSchema.safeParse(req.params.resourceId);
  const parsedBody = resourceUpdateSchema.safeParse(req.body);

  if (!departmentId) {
    return res.status(403).json({
      success: false,
      message: "Department access is required.",
    });
  }

  if (!parsedId.success) {
    return validationError(res, "Invalid resource ID.");
  }

  if (!parsedBody.success) {
    return validationError(
      res,
      parsedBody.error.issues[0]?.message ?? "Invalid resource.",
    );
  }

  const isDesignDepartment =
    req.managementDepartment?.departmentSlug === "design";

  if (isDesignDepartment && parsedBody.data.category === null) {
    return validationError(res, "Design resource categories cannot be empty.");
  }

  if (!isDesignDepartment && parsedBody.data.category != null) {
    return validationError(
      res,
      "Resource categories are only available to the Design department.",
    );
  }

  try {
    const existing = await prisma.departmentResource.findFirst({
      where: {
        id: parsedId.data,
        departmentId,
      },
      select: { id: true },
    });

    if (!existing) {
      return res.status(404).json({
        success: false,
        message: "Resource not found.",
      });
    }

    const resource = await prisma.departmentResource.update({
      where: { id: existing.id },
      data: parsedBody.data,
      select: {
        id: true,
        title: true,
        description: true,
        url: true,
        type: true,
        createdAt: true,
        updatedAt: true,
        createdBy: {
          select: { id: true, name: true },
        },
        category: true,
      },
    });

    return res.status(200).json({
      success: true,
      data: resource,
    });
  } catch (error) {
    console.error("Department resource update error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update resource.",
    });
  }
});

router.delete("/resources/:resourceId", requireHead, async (req, res) => {
  const departmentId = getDepartmentId(req);
  const parsedId = idSchema.safeParse(req.params.resourceId);

  if (!departmentId) {
    return res.status(403).json({
      success: false,
      message: "Department access is required.",
    });
  }

  if (!parsedId.success) {
    return validationError(res, "Invalid resource ID.");
  }

  try {
    const result = await prisma.departmentResource.deleteMany({
      where: {
        id: parsedId.data,
        departmentId,
      },
    });

    if (result.count === 0) {
      return res.status(404).json({
        success: false,
        message: "Resource not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Resource deleted.",
    });
  } catch (error) {
    console.error("Department resource deletion error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to delete resource.",
    });
  }
});

// DESIGN UI/UX REVIEWS

router.get("/design-reviews", requireDesignDepartment, async (req, res) => {
  const departmentId = getDepartmentId(req);

  if (!departmentId) {
    return res.status(403).json({
      success: false,
      message: "Department access is required.",
    });
  }

  try {
    const reviews = await prisma.departmentDesignReview.findMany({
      where: { departmentId },
      select: {
        id: true,
        title: true,
        designUrl: true,
        status: true,
        findings: true,
        recommendations: true,
        reviewedAt: true,
        createdAt: true,
        updatedAt: true,
        createdBy: {
          select: { id: true, name: true },
        },
      },
      orderBy: { updatedAt: "desc" },
    });

    return res.status(200).json({
      success: true,
      data: reviews,
    });
  } catch (error) {
    console.error("Design reviews retrieval error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load design reviews.",
    });
  }
});

router.post(
  "/design-reviews",
  requireDesignDepartment,
  requireHead,
  async (req, res) => {
    const departmentId = getDepartmentId(req);
    const userId = getUserId(req);

    if (!departmentId || !userId) {
      return res.status(403).json({
        success: false,
        message: "Department access is required.",
      });
    }

    const parsed = designReviewCreateSchema.safeParse(req.body);

    if (!parsed.success) {
      return validationError(
        res,
        parsed.error.issues[0]?.message ?? "Invalid design review.",
      );
    }

    const findings = parsed.data.findings ?? "";
    const recommendations = parsed.data.recommendations ?? "";

    if (
      parsed.data.status === "COMPLETED" &&
      (!findings.trim() || !recommendations.trim())
    ) {
      return validationError(
        res,
        "Completed reviews require findings and recommendations.",
      );
    }

    try {
      const review = await prisma.departmentDesignReview.create({
        data: {
          title: parsed.data.title,
          designUrl: parsed.data.designUrl,
          status: parsed.data.status,
          findings,
          recommendations,
          reviewedAt: parsed.data.status === "COMPLETED" ? new Date() : null,
          departmentId,
          createdById: userId,
        },
        select: {
          id: true,
          title: true,
          designUrl: true,
          status: true,
          findings: true,
          recommendations: true,
          reviewedAt: true,
          createdAt: true,
          updatedAt: true,
          createdBy: {
            select: { id: true, name: true },
          },
        },
      });

      return res.status(201).json({
        success: true,
        data: review,
      });
    } catch (error) {
      console.error("Design review creation error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to create design review.",
      });
    }
  },
);

router.patch(
  "/design-reviews/:reviewId",
  requireDesignDepartment,
  requireHead,
  async (req, res) => {
    const departmentId = getDepartmentId(req);
    const parsedId = idSchema.safeParse(req.params.reviewId);
    const parsedBody = designReviewUpdateSchema.safeParse(req.body);

    if (!departmentId) {
      return res.status(403).json({
        success: false,
        message: "Department access is required.",
      });
    }

    if (!parsedId.success) {
      return validationError(res, "Invalid design review ID.");
    }

    if (!parsedBody.success) {
      return validationError(
        res,
        parsedBody.error.issues[0]?.message ?? "Invalid design review.",
      );
    }

    try {
      const existing = await prisma.departmentDesignReview.findFirst({
        where: {
          id: parsedId.data,
          departmentId,
        },
        select: {
          id: true,
          status: true,
          findings: true,
          recommendations: true,
          reviewedAt: true,
        },
      });

      if (!existing) {
        return res.status(404).json({
          success: false,
          message: "Design review not found.",
        });
      }

      const nextStatus = parsedBody.data.status ?? existing.status;
      const nextFindings = parsedBody.data.findings ?? existing.findings;
      const nextRecommendations =
        parsedBody.data.recommendations ?? existing.recommendations;

      if (
        nextStatus === "COMPLETED" &&
        (!nextFindings.trim() || !nextRecommendations.trim())
      ) {
        return validationError(
          res,
          "Completed reviews require findings and recommendations.",
        );
      }

      let reviewedAt: Date | null = null;

      if (nextStatus === "COMPLETED") {
        reviewedAt =
          existing.status === "COMPLETED" && existing.reviewedAt
            ? existing.reviewedAt
            : new Date();
      }

      const review = await prisma.departmentDesignReview.update({
        where: { id: existing.id },
        data: {
          ...parsedBody.data,
          reviewedAt,
        },
        select: {
          id: true,
          title: true,
          designUrl: true,
          status: true,
          findings: true,
          recommendations: true,
          reviewedAt: true,
          createdAt: true,
          updatedAt: true,
          createdBy: {
            select: { id: true, name: true },
          },
        },
      });

      return res.status(200).json({
        success: true,
        data: review,
      });
    } catch (error) {
      console.error("Design review update error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to update design review.",
      });
    }
  },
);

router.delete(
  "/design-reviews/:reviewId",
  requireDesignDepartment,
  requireHead,
  async (req, res) => {
    const departmentId = getDepartmentId(req);
    const parsedId = idSchema.safeParse(req.params.reviewId);

    if (!departmentId) {
      return res.status(403).json({
        success: false,
        message: "Department access is required.",
      });
    }

    if (!parsedId.success) {
      return validationError(res, "Invalid design review ID.");
    }

    try {
      const result = await prisma.departmentDesignReview.deleteMany({
        where: {
          id: parsedId.data,
          departmentId,
        },
      });

      if (result.count === 0) {
        return res.status(404).json({
          success: false,
          message: "Design review not found.",
        });
      }

      return res.status(200).json({
        success: true,
        message: "Design review deleted.",
      });
    } catch (error) {
      console.error("Design review deletion error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to delete design review.",
      });
    }
  },
);

export default router;
