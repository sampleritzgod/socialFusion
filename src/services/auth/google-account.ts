import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { createOrganizationWithOwner } from "@/services/workspace/workspace-service";

type Db = PrismaClient | Prisma.TransactionClient;

export const GOOGLE_LINK_COOKIE = "sf_google_link";
const LINK_TTL_MS = 5 * 60 * 1000;

export type GoogleSignInResolution =
  | { status: "ok"; userId: string; linkedNow: boolean; isNewUser: boolean }
  | { status: "unverified_email" }
  | { status: "account_not_linked" }
  | { status: "already_linked_elsewhere" }
  | { status: "provider_already_linked" }
  | { status: "user_missing" };

function getSigningSecret(): string {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret || secret.length < 16) {
    throw new Error("AUTH_SECRET must be configured to sign Google link tokens.");
  }
  return secret;
}

function hmacSign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload, "utf8").digest("base64url");
}

/**
 * Creates a short-lived (5 min) HMAC-signed cookie binding an explicit Google
 * account-linking attempt to the already-authenticated SocialFusion User ID.
 */
export function createGoogleLinkToken(userId: string, secret?: string): string {
  const signingSecret = secret ?? getSigningSecret();
  const nonce = randomBytes(16).toString("base64url");
  const expiresAt = Date.now() + LINK_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ userId, nonce, expiresAt }), "utf8").toString(
    "base64url",
  );
  const signature = hmacSign(payload, signingSecret);
  return `${payload}.${signature}`;
}

export function verifyGoogleLinkToken(raw: string | undefined, secret?: string): string | null {
  if (!raw) return null;
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const [payload, providedSig] = parts;
  if (!payload || !providedSig) return null;

  try {
    const signingSecret = secret ?? getSigningSecret();
    const expectedSig = hmacSign(payload, signingSecret);
    const a = Buffer.from(providedSig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      userId?: unknown;
      expiresAt?: unknown;
    };
    if (typeof parsed.userId !== "string" || parsed.userId.length === 0) return null;
    if (typeof parsed.expiresAt !== "number" || Date.now() > parsed.expiresAt) return null;
    return parsed.userId;
  } catch {
    return null;
  }
}

/**
 * Resolves a verified Google OAuth sign-in into a persistent SocialFusion DB `User.id`.
 *
 * Security rules:
 * 1. Never uses Google's external `providerAccountId` (`sub`) as our session `User.id`.
 * 2. Never automatically links an existing email/password user solely by matching email.
 * 3. Allows explicit linking only when `linkToUserId` comes from a verified, signed
 *    short-lived cookie set while the user was already authenticated.
 * 4. Preserves existing `passwordHash` and `OrganizationMember` rows during linking.
 */
export async function resolveGoogleSignIn(
  db: Db,
  input: {
    providerAccountId: string;
    email: string;
    emailVerified: boolean;
    name?: string | null;
    image?: string | null;
    linkToUserId?: string | null;
  },
): Promise<GoogleSignInResolution> {
  const email = input.email.trim().toLowerCase();
  const provider = "google";

  if (!input.emailVerified) {
    return { status: "unverified_email" };
  }

  // Case A: Explicit authenticated account linking flow
  if (input.linkToUserId) {
    const targetUser = await db.user.findUnique({
      where: { id: input.linkToUserId },
      select: { id: true },
    });
    if (!targetUser) return { status: "user_missing" };

    const existingGoogle = await db.authAccount.findUnique({
      where: {
        provider_providerAccountId: {
          provider,
          providerAccountId: input.providerAccountId,
        },
      },
      select: { userId: true },
    });
    if (existingGoogle && existingGoogle.userId !== targetUser.id) {
      return { status: "already_linked_elsewhere" };
    }

    const userExistingProvider = await db.authAccount.findUnique({
      where: {
        userId_provider: {
          userId: targetUser.id,
          provider,
        },
      },
      select: { providerAccountId: true },
    });
    if (userExistingProvider && userExistingProvider.providerAccountId !== input.providerAccountId) {
      return { status: "provider_already_linked" };
    }

    if (!existingGoogle) {
      await db.authAccount.create({
        data: {
          userId: targetUser.id,
          provider,
          providerAccountId: input.providerAccountId,
          email,
        },
      });
    }

    return { status: "ok", userId: targetUser.id, linkedNow: !existingGoogle, isNewUser: false };
  }

  // Case B: Returning user with an existing verified Google AuthAccount link
  const existingLink = await db.authAccount.findUnique({
    where: {
      provider_providerAccountId: {
        provider,
        providerAccountId: input.providerAccountId,
      },
    },
    select: { userId: true },
  });
  if (existingLink) {
    return { status: "ok", userId: existingLink.userId, linkedNow: false, isNewUser: false };
  }

  // Case C: Existing email/password (or other) account with matching email — NEVER auto-link
  const existingEmailUser = await db.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (existingEmailUser) {
    return { status: "account_not_linked" };
  }

  // Case D: Brand-new user — atomically create User, AuthAccount, and initial workspace
  const displayName = (input.name?.trim() || email.split("@")[0] || "User").slice(0, 80);

  const runTx = async (tx: Db) => {
    const user = await tx.user.create({
      data: {
        email,
        name: displayName,
        image: input.image ?? null,
        passwordHash: null,
        emailVerified: new Date(),
        authAccounts: {
          create: {
            provider,
            providerAccountId: input.providerAccountId,
            email,
          },
        },
      },
      select: { id: true },
    });
    await createOrganizationWithOwner(tx, user.id, `${displayName}'s workspace`);
    return user.id;
  };

  try {
    const userId =
      "$transaction" in db && typeof db.$transaction === "function"
        ? await db.$transaction((tx) => runTx(tx))
        : await runTx(db);
    return { status: "ok", userId, linkedNow: false, isNewUser: true };
  } catch (err) {
    // Handle concurrent duplicate-signup race safely without auto-linking.
    if (typeof err === "object" && err !== null && "code" in err && err.code === "P2002") {
      const retryLink = await db.authAccount.findUnique({
        where: {
          provider_providerAccountId: {
            provider,
            providerAccountId: input.providerAccountId,
          },
        },
        select: { userId: true },
      });
      if (retryLink) {
        return { status: "ok", userId: retryLink.userId, linkedNow: false, isNewUser: false };
      }
      return { status: "account_not_linked" };
    }
    throw err;
  }
}

export async function getUserAuthMethods(
  db: Db,
  userId: string,
): Promise<{ hasPassword: boolean; googleLinked: boolean; googleEmail: string | null }> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      passwordHash: true,
      authAccounts: {
        where: { provider: "google" },
        select: { email: true },
        take: 1,
      },
    },
  });
  return {
    hasPassword: Boolean(user?.passwordHash),
    googleLinked: Boolean(user?.authAccounts.length),
    googleEmail: user?.authAccounts[0]?.email ?? null,
  };
}
