import { Router } from "express";
import {
  requireManagementSession,
  requireRequestedDepartmentMembership,
} from "../middleware/management-auth";
import { requireAuthProxy } from "../middleware/auth-proxy";
import { getDepartmentWorkspace } from "../services/management-department";
import managementContentRoutes from "./management-content.routes";
import managementMarketingRoutes from "./management-marketing.routes";
import managementPeopleRoutes from "./management-people.routes";

const router = Router();

// All management endpoints require a trusted authenticated session
// and active internal organization membership.
router.use(requireAuthProxy);
router.use(requireManagementSession);
router.use("/departments/:departmentSlug", managementContentRoutes);
router.use("/departments/:departmentSlug", managementMarketingRoutes);
router.use("/departments/:departmentSlug", managementPeopleRoutes);

router.get("/me", (req, res) => {
  const user = req.managementUser;
  const access = req.managementAccess;

  if (!user || !access) {
    return res.status(401).json({
      success: false,
      message: "Authentication required.",
    });
  }

  return res.status(200).json({
    success: true,
    data: {
      user,
      organization: access.organization,
      departments: access.departments,
    },
  });
});

router.get(
  "/departments/:departmentSlug",
  requireRequestedDepartmentMembership,
  async (req, res) => {
    const departmentAccess = req.managementDepartment;

    if (!departmentAccess) {
      return res.status(403).json({
        success: false,
        message: "Department access is required.",
      });
    }

    try {
      const department = await getDepartmentWorkspace(
        departmentAccess.departmentId,
      );

      if (!department) {
        return res.status(404).json({
          success: false,
          message: "Department not found.",
        });
      }

      return res.status(200).json({
        success: true,
        data: {
          ...department,
          currentUserRole: departmentAccess.role,
        },
      });
    } catch (error) {
      console.error("Department workspace retrieval error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to load department information.",
      });
    }
  },
);

export default router;
