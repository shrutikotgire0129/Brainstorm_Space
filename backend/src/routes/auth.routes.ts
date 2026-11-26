import { Router } from "express";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
import {
  authenticateUser,
  createUserSession,
  getSessionUser,
  registerUser,
  revokeUserSession,
} from "../lib/user-auth";
import { requireAuthProxy } from "../middleware/auth-proxy";

const router = Router();

const SESSION_COOKIE_NAME = "brainstorm_space_session";

const registrationSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(254),
  password: z
    .string()
    .min(12)
    .max(128)
    .regex(/[A-Za-z]/, "Password must contain a letter")
    .regex(/[0-9]/, "Password must contain a number"),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

const registrationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many registration attempts. Please try again later.",
  },
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many login attempts. Please try again later.",
  },
});

function getSessionToken(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;

  const cookie = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE_NAME}=`));

  if (!cookie) return null;

  const token = cookie.slice(SESSION_COOKIE_NAME.length + 1);

  return /^[A-Za-z0-9_-]{40,128}$/.test(token) ? token : null;
}

// Every authentication endpoint is accessible only through the trusted proxy.
router.use(requireAuthProxy);

// Register a new account and create its session.
router.post("/register", registrationLimiter, async (req, res) => {
  try {
    const result = registrationSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid registration details",
        errors: result.error.flatten(),
      });
    }

    const registration = await registerUser(
      result.data.name,
      result.data.email,
      result.data.password,
    );

    return res.status(201).json({
      success: true,
      message: "Account created successfully",
      data: {
        user: registration.user,
        sessionToken: registration.session.token,
        expiresAt: registration.session.expiresAt,
      },
    });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "EMAIL_ALREADY_REGISTERED"
    ) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists.",
      });
    }

    console.error("User registration error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create account. Please try again.",
    });
  }
});

// Authenticate an existing account and create a session.
router.post("/login", loginLimiter, async (req, res) => {
  try {
    const result = loginSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid login details",
      });
    }

    const authentication = await authenticateUser(
      result.data.email,
      result.data.password,
    );

    if (!authentication.success) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    const session = await createUserSession(authentication.user.id);

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        user: authentication.user,
        sessionToken: session.token,
        expiresAt: session.expiresAt,
      },
    });
  } catch (error) {
    console.error("User login error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to log in. Please try again.",
    });
  }
});

// Retrieve the current authenticated user.
router.get("/me", async (req, res) => {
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

    return res.status(200).json({
      success: true,
      data: { user },
    });
  } catch (error) {
    console.error("Get authenticated user error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve account information.",
    });
  }
});

// Revoke the current session.
router.post("/logout", async (req, res) => {
  try {
    const token = getSessionToken(req.headers.cookie);

    if (token) {
      await revokeUserSession(token);
    }

    return res.status(200).json({
      success: true,
      message: "Logged out successfully.",
    });
  } catch (error) {
    console.error("User logout error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to log out. Please try again.",
    });
  }
});

export default router;
