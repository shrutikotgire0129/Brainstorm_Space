import type { Request, RequestHandler } from "express";
import { getSessionUser, type PublicUser } from "../lib/user-auth";
import {
  getManagementAccess,
  type ManagementAccess,
  type ManagementDepartmentAccess,
} from "../services/management-access";

const SESSION_COOKIE_NAME = "brainstorm_space_session";

declare global {
  namespace Express {
    interface Request {
      managementUser?: PublicUser;
      managementAccess?: ManagementAccess;
      managementDepartment?: ManagementDepartmentAccess;
    }
  }
}

function getSessionToken(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) {
    return null;
  }

  const cookie = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE_NAME}=`));

  if (!cookie) {
    return null;
  }

  const token = cookie.slice(SESSION_COOKIE_NAME.length + 1);

  return /^[A-Za-z0-9_-]{40,128}$/.test(token) ? token : null;
}

export const requireManagementSession: RequestHandler = async (
  req,
  res,
  next,
) => {
  try {
    const token = getSessionToken(req.headers.cookie);

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    const user = await getSessionUser(token);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Your session is invalid or has expired.",
      });
    }

    const managementAccess = await getManagementAccess(user.id);

    if (!managementAccess) {
      return res.status(403).json({
        success: false,
        message: "Internal management access is not enabled for this account.",
      });
    }

    req.managementUser = user;
    req.managementAccess = managementAccess;

    return next();
  } catch (error) {
    console.error("Management session verification error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to verify management access.",
    });
  }
};

export function requireDepartmentMembership(
  departmentSlug: string,
): RequestHandler {
  return (req, res, next) => {
    const user = req.managementUser;
    const access = req.managementAccess;

    if (!user || !access) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    const departmentAccess = access.departments.find(
      (department) => department.departmentSlug === departmentSlug,
    );

    if (!departmentAccess) {
      return res.status(403).json({
        success: false,
        message: "You do not have access to this department.",
      });
    }

    req.managementDepartment = departmentAccess;

    return next();
  };
}

export function requireDepartmentHead(departmentSlug: string): RequestHandler {
  return (req, res, next) => {
    const user = req.managementUser;
    const access = req.managementAccess;

    if (!user || !access) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    const departmentAccess = access.departments.find(
      (department) => department.departmentSlug === departmentSlug,
    );

    if (!departmentAccess || departmentAccess.role !== "HEAD") {
      return res.status(403).json({
        success: false,
        message: "Department head access required.",
      });
    }

    req.managementDepartment = departmentAccess;

    return next();
  };
}

export function getManagementRequestContext(req: Request): {
  user: PublicUser;
  access: ManagementAccess;
} | null {
  if (!req.managementUser || !req.managementAccess) {
    return null;
  }

  return {
    user: req.managementUser,
    access: req.managementAccess,
  };
}

export const requireRequestedDepartmentMembership: RequestHandler = (
  req,
  res,
  next,
) => {
  const user = req.managementUser;
  const access = req.managementAccess;
  const departmentSlug = req.params.departmentSlug;

  if (!user || !access) {
    return res.status(401).json({
      success: false,
      message: "Authentication required.",
    });
  }

  if (typeof departmentSlug !== "string" || !departmentSlug.trim()) {
    return res.status(400).json({
      success: false,
      message: "A valid department is required.",
    });
  }

  const departmentAccess = access.departments.find(
    (department) => department.departmentSlug === departmentSlug,
  );

  if (!departmentAccess) {
    return res.status(403).json({
      success: false,
      message: "You do not have access to this department.",
    });
  }

  req.managementDepartment = departmentAccess;
  return next();
};
