import type { Request, RequestHandler } from "express";
import {
  getSessionUser,
  type PublicUser,
} from "../lib/user-auth";

const SESSION_COOKIE_NAME = "brainstorm_space_session";

export type AdminPermission =
  | "dashboard:read"
  | "users:read"
  | "users:manage"
  | "rooms:read"
  | "rooms:manage"
  | "audit:read";

const ROLE_PERMISSIONS: Record<
  PublicUser["role"],
  readonly AdminPermission[]
> = {
  USER: [],
  SUPER_ADMIN: [
    "dashboard:read",
    "users:read",
    "users:manage",
    "rooms:read",
    "rooms:manage",
    "audit:read",
  ],
  OPS_ADMIN: [
    "dashboard:read",
    "rooms:read",
    "rooms:manage",
    "audit:read",
  ],
  PEOPLE_ADMIN: [
    "dashboard:read",
    "users:read",
    "users:manage",
    "audit:read",
  ],
};

declare global {
  namespace Express {
    interface Request {
      adminUser?: PublicUser;
    }
  }
}

function getSessionToken(
  cookieHeader: string | undefined,
): string | null {
  if (!cookieHeader) return null;

  const cookie = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE_NAME}=`));

  if (!cookie) return null;

  const token = cookie.slice(SESSION_COOKIE_NAME.length + 1);

  return /^[A-Za-z0-9_-]{40,128}$/.test(token) ? token : null;
}

export const requireAdminSession: RequestHandler = async (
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

    if (user.role === "USER") {
      return res.status(403).json({
        success: false,
        message: "Administrator access required.",
      });
    }

    req.adminUser = user;
    return next();
  } catch (error) {
    console.error("Admin session verification error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to verify administrator access.",
    });
  }
};

export function requirePermission(
  permission: AdminPermission,
): RequestHandler {
  return (req: Request, res, next) => {
    const user = req.adminUser;

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    if (!ROLE_PERMISSIONS[user.role].includes(permission)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to perform this action.",
      });
    }

    return next();
  };
}

export function getAdminPermissions(
  role: PublicUser["role"],
): readonly AdminPermission[] {
  return ROLE_PERMISSIONS[role];
}
