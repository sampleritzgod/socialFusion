import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Platform, Prisma, PrismaClient } from "@/generated/prisma/client";
import { decryptToken } from "@/lib/crypto/token-encryption";

type Db = PrismaClient | Prisma.TransactionClient;

export const OAUTH_NONCE_COOKIE = "sf_oauth_nonce";
export const FB_SELECT_COOKIE = "sf_fb_select";
export const IG_SELECT_COOKIE = "sf_ig_select";
const ALLOWED_RETURN_PATHS = new Set(["/accounts"]);
const DEFAULT_TTL_MINUTES = 10;

export type OAuthStateErrorCode =
  | "invalid"
  | "expired_or_replayed"
  | "user_mismatch"
  | "org_mismatch";

export class OAuthStateError extends Error {
  readonly code: OAuthStateErrorCode;
  constructor(code: OAuthStateErrorCode, message: string) {
    super(message);
    this.name = "OAuthStateError";
    this.code = code;
  }
}

export function hashOAuthToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/** Allowlist redirect targets to prevent open-redirect vulnerabilities. */
export function sanitizeReturnTo(raw: string | null | undefined): string {
  if (!raw) return "/accounts";
  const trimmed = raw.trim();
  return ALLOWED_RETURN_PATHS.has(trimmed) ? trimmed : "/accounts";
}

/** Generates a PKCE S256 verifier/challenge pair using CSPRNG entropy. */
export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256").update(codeVerifier, "ascii").digest("base64url");
  return { codeVerifier, codeChallenge };
}

export async function createOAuthState(
  db: Db,
  input: {
    provider: Platform;
    organizationId: string;
    userId: string;
    intent?: "connect" | "reconnect" | "publish_upgrade" | "fb_select" | "ig_select";
    codeVerifier?: string | null;
    returnTo?: string | null;
    pendingPayloadEnc?: string | null;
    ttlMinutes?: number;
  },
): Promise<{ stateToken: string; expiresAt: Date }> {
  const stateToken = randomBytes(32).toString("base64url");
  const stateHash = hashOAuthToken(stateToken);
  const expiresAt = new Date(Date.now() + (input.ttlMinutes ?? DEFAULT_TTL_MINUTES) * 60 * 1000);

  await db.oAuthState.create({
    data: {
      stateHash,
      provider: input.provider,
      organizationId: input.organizationId,
      userId: input.userId,
      intent: input.intent ?? "connect",
      codeVerifier: input.codeVerifier ?? null,
      returnTo: sanitizeReturnTo(input.returnTo),
      pendingPayloadEnc: input.pendingPayloadEnc ?? null,
      expiresAt,
    },
  });

  return { stateToken, expiresAt };
}

/**
 * Atomically consumes a single-use OAuth state token. Protects against CSRF,
 * invalid tokens, expiry, replay, and cross-user / cross-workspace hijacking.
 */
export async function consumeOAuthState(
  db: PrismaClient,
  input: {
    stateToken: string | null | undefined;
    provider: Platform;
    expectedUserId: string;
    expectedOrganizationId?: string;
    expectedIntent?: string;
  },
) {
  if (!input.stateToken || input.stateToken.length < 16) {
    throw new OAuthStateError("invalid", "Invalid OAuth state.");
  }

  const stateHash = hashOAuthToken(input.stateToken);
  const now = new Date();

  return db.$transaction(async (tx) => {
    const existing = await tx.oAuthState.findUnique({
      where: { stateHash },
    });

    if (!existing || existing.provider !== input.provider) {
      throw new OAuthStateError("invalid", "Invalid OAuth state.");
    }
    if (existing.userId !== input.expectedUserId) {
      throw new OAuthStateError("user_mismatch", "OAuth state does not belong to the current user.");
    }
    if (input.expectedOrganizationId && existing.organizationId !== input.expectedOrganizationId) {
      throw new OAuthStateError(
        "org_mismatch",
        "OAuth state does not match the active workspace.",
      );
    }
    if (input.expectedIntent && existing.intent !== input.expectedIntent) {
      throw new OAuthStateError("invalid", "OAuth state intent mismatch.");
    }

    const updated = await tx.oAuthState.updateMany({
      where: {
        id: existing.id,
        consumedAt: null,
        expiresAt: { gt: now },
      },
      data: { consumedAt: now },
    });

    if (updated.count !== 1) {
      throw new OAuthStateError(
        "expired_or_replayed",
        "OAuth authorization has expired or was already used.",
      );
    }

    return {
      ...existing,
      consumedAt: now,
    };
  });
}

export async function readPendingOAuthSelection<T>(
  db: Db,
  input: {
    selectionToken: string | null | undefined;
    provider: Platform;
    userId: string;
    organizationId: string;
    aad: string;
    expectedIntent?: "fb_select" | "ig_select";
  },
): Promise<{ id: string; intent: string; data: T } | null> {
  if (!input.selectionToken || input.selectionToken.length < 16) return null;
  const expectedIntent = input.expectedIntent ?? "fb_select";
  const stateHash = hashOAuthToken(input.selectionToken);
  const record = await db.oAuthState.findUnique({
    where: { stateHash },
    select: {
      id: true,
      provider: true,
      userId: true,
      organizationId: true,
      intent: true,
      pendingPayloadEnc: true,
      expiresAt: true,
      consumedAt: true,
    },
  });

  if (
    !record ||
    record.provider !== input.provider ||
    record.intent !== expectedIntent ||
    record.userId !== input.userId ||
    record.organizationId !== input.organizationId ||
    record.consumedAt !== null ||
    record.expiresAt <= new Date() ||
    !record.pendingPayloadEnc
  ) {
    return null;
  }

  try {
    const decrypted = decryptToken(record.pendingPayloadEnc, input.aad);
    return {
      id: record.id,
      intent: record.intent,
      data: JSON.parse(decrypted) as T,
    };
  } catch {
    return null;
  }
}
