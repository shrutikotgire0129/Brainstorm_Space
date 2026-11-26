import type { Request, Response, NextFunction } from "express";
import { timingSafeEqual } from "node:crypto";

export function requireAuthProxy(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const configuredSecret = process.env.AUTH_PROXY_SECRET;

  if (!configuredSecret) {
    return res.status(503).json({
      success: false,
      message: "Authentication service is temporarily unavailable.",
    });
  }

  const suppliedSecret = req.get("x-auth-proxy-secret");

  if (!suppliedSecret) {
    return res.status(401).json({
      success: false,
      message: "Unauthorized request.",
    });
  }

  const expectedBuffer = Buffer.from(configuredSecret, "utf8");
  const suppliedBuffer = Buffer.from(suppliedSecret, "utf8");

  if (
    expectedBuffer.length !== suppliedBuffer.length ||
    !timingSafeEqual(expectedBuffer, suppliedBuffer)
  ) {
    return res.status(401).json({
      success: false,
      message: "Unauthorized request.",
    });
  }

  return next();
}
