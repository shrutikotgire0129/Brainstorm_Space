import argon2 from "argon2";
import { prisma } from "./prisma";
import { generateSecureToken, hashToken } from "./owner-auth";
import { Prisma } from "../generated/prisma/client";

const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

const DUMMY_PASSWORD_HASH = argon2.hash(
  "brainstorm-space-invalid-login-timing-check",
  ARGON2_OPTIONS,
);

export type PublicUser = {
  id: string;
  name: string;
  email: string;
  role: "USER" | "SUPER_ADMIN" | "OPS_ADMIN" | "PEOPLE_ADMIN";
};

export type AuthenticationResult =
  | {
      success: true;
      user: PublicUser;
    }
  | {
      success: false;
    };

export type CreatedSession = {
  token: string;
  expiresAt: Date;
};

const publicUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
} as const;

export async function registerUser(
  name: string,
  email: string,
  password: string,
): Promise<{ user: PublicUser; session: CreatedSession }> {
  const normalizedEmail = email.trim().toLowerCase();

  const normalizedName = name.trim();

  const passwordHash = await argon2.hash(password, ARGON2_OPTIONS);

  const token = generateSecureToken();

  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  try {
    const user = await prisma.$transaction(async (transaction) => {
      const createdUser = await transaction.user.create({
        data: {
          name: normalizedName,
          email: normalizedEmail,
          passwordHash,
        },
        select: publicUserSelect,
      });

      await transaction.userSession.create({
        data: {
          userId: createdUser.id,
          tokenHash: hashToken(token),
          expiresAt,
        },
      });

      return createdUser;
    });

    return {
      user,
      session: {
        token,
        expiresAt,
      },
    };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new Error("EMAIL_ALREADY_REGISTERED");
    }

    throw error;
  }
}

export async function authenticateUser(
  email: string,
  password: string,
): Promise<AuthenticationResult> {
  const normalizedEmail = email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: {
      email: normalizedEmail,
    },
  });

  if (!user) {
    await argon2.verify(await DUMMY_PASSWORD_HASH, password);

    return { success: false };
  }

  const passwordMatches = await argon2.verify(user.passwordHash, password);

  if (!passwordMatches || user.status !== "ACTIVE") {
    return { success: false };
  }

  return {
    success: true,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    },
  };
}

export async function createUserSession(
  userId: string,
): Promise<CreatedSession> {
  const token = generateSecureToken();

  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  await prisma.$transaction(async (transaction) => {
    const user = await transaction.user.findUnique({
      where: { id: userId },
      select: { status: true },
    });

    if (!user || user.status !== "ACTIVE") {
      throw new Error("ACCOUNT_SUSPENDED");
    }

    await transaction.userSession.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        expiresAt,
      },
    });
  });

  return {
    token,
    expiresAt,
  };
}

export async function getSessionUser(
  token: string,
): Promise<PublicUser | null> {
  if (!/^[A-Za-z0-9_-]{40,128}$/.test(token)) {
    return null;
  }

  const session = await prisma.userSession.findFirst({
    where: {
      tokenHash: hashToken(token),
      revokedAt: null,
      expiresAt: {
        gt: new Date(),
      },
      user: {
        status: "ACTIVE",
      },
    },
    select: {
      user: {
        select: publicUserSelect,
      },
    },
  });

  return session?.user ?? null;
}

export async function revokeUserSession(token: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]{40,128}$/.test(token)) {
    return;
  }

  await prisma.userSession.updateMany({
    where: {
      tokenHash: hashToken(token),
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  });
}
