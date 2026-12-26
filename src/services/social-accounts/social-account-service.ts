import "server-only";
import { ConnectionMode, SocialAccountStatus } from "@/generated/prisma/enums";
import type { Platform, Prisma, PrismaClient } from "@/generated/prisma/client";
import { decryptToken, encryptToken } from "@/lib/crypto/token-encryption";
import { can } from "@/lib/permissions";
import {
  assertAffectedCount,
  assertOrgMember,
  assertTenantRecord,
  scopeByOrg,
  scopeRecordByOrg,
  TenantForbiddenError,
  type TenantContext,
} from "@/lib/tenant";
import type { SupportedPlatform } from "@/config/platforms";
import { MetaTokenInvalidError } from "@/services/integrations/facebook-oauth";
import { getPlatformIntegration } from "@/services/platforms/registry";
import {
  PlatformTokenInvalidError,
  PlatformUnsupportedOperationError,
  type PlatformVerifyOverrides,
} from "@/services/platforms/types";

type Db = PrismaClient | Prisma.TransactionClient;

export class DuplicateSocialAccountError extends Error {
  constructor() {
    super("This social account is already connected to this workspace.");
    this.name = "DuplicateSocialAccountError";
  }
}

export class UnsupportedIntegrationPlatformError extends Error {
  constructor() {
    super("Live verification is currently supported only for Facebook Pages and Instagram Professional accounts.");
    this.name = "UnsupportedIntegrationPlatformError";
  }
}

/**
 * Safe projection that NEVER selects `accessTokenEnc`, `refreshTokenEnc`, or
 * `encryptionKeyVersion`. Provider account IDs and verification metadata are
 * safe to show inside the authorized workspace.
 */
export const SOCIAL_ACCOUNT_SELECT = {
  id: true,
  organizationId: true,
  platform: true,
  mode: true,
  platformAccountId: true,
  displayName: true,
  handle: true,
  avatarUrl: true,
  accountType: true,
  status: true,
  scopes: true,
  pageTasks: true,
  tokenExpiresAt: true,
  lastVerifiedAt: true,
  lastError: true,
  createdAt: true,
  updatedAt: true,
  connectedBy: {
    select: { id: true, name: true, email: true },
  },
  _count: {
    select: { targets: true, analytics: true },
  },
} satisfies Prisma.SocialAccountSelect;

export type SocialAccountSummary = Prisma.SocialAccountGetPayload<{
  select: typeof SOCIAL_ACCOUNT_SELECT;
}>;

export function buildTokenAad(organizationId: string, platform: Platform): string {
  return `${organizationId}:${platform}`;
}

/**
 * Lists only genuine `LIVE` connected accounts for the verified workspace.
 * Historical `DEMO` records (if any exist in the database) are preserved without
 * deletion and are never displayed as genuine connected accounts.
 */
export async function listConnectedSocialAccounts(
  db: Db,
  ctx: TenantContext,
): Promise<SocialAccountSummary[]> {
  if (!can(ctx.role, "read")) {
    throw new TenantForbiddenError();
  }
  return db.socialAccount.findMany({
    where: scopeByOrg(ctx, { mode: ConnectionMode.LIVE }),
    select: SOCIAL_ACCOUNT_SELECT,
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
  });
}

export async function getSocialAccountById(
  db: Db,
  ctx: TenantContext,
  accountId: string,
): Promise<SocialAccountSummary> {
  if (!can(ctx.role, "read")) {
    throw new TenantForbiddenError();
  }
  const record = await db.socialAccount.findFirst({
    where: scopeRecordByOrg(ctx, accountId),
    select: SOCIAL_ACCOUNT_SELECT,
  });
  return assertTenantRecord(record, "Social account");
}

export function summarizeConnectedSocialAccounts(
  accounts: ReadonlyArray<{ status: SocialAccountStatus; lastVerifiedAt: Date | null }>,
): { connected: number; reauthRequired: number; disconnected: number } {
  let connected = 0;
  let reauthRequired = 0;
  let disconnected = 0;

  for (const account of accounts) {
    if (account.status === SocialAccountStatus.ACTIVE && account.lastVerifiedAt !== null) {
      connected += 1;
    } else if (account.status === SocialAccountStatus.REAUTH_REQUIRED) {
      reauthRequired += 1;
    } else if (
      account.status === SocialAccountStatus.REVOKED ||
      account.status === SocialAccountStatus.DISABLED
    ) {
      disconnected += 1;
    }
  }

  return { connected, reauthRequired, disconnected };
}

export async function countConnectedSocialAccounts(
  db: Db,
  ctx: Pick<TenantContext, "organizationId" | "role">,
): Promise<{ connected: number; reauthRequired: number; disconnected: number }> {
  if (!can(ctx.role, "read")) {
    throw new TenantForbiddenError();
  }
  const rows = await db.socialAccount.findMany({
    where: scopeByOrg(ctx, { mode: ConnectionMode.LIVE }),
    select: { status: true, lastVerifiedAt: true },
  });
  return summarizeConnectedSocialAccounts(rows);
}

/**
 * Persists a provider-verified live social account with AES-256-GCM encrypted
 * credentials bound to `(organizationId, platform)` AAD.
 */
export async function persistVerifiedLiveSocialAccount(
  db: Db,
  ctx: TenantContext,
  input: {
    platform: SupportedPlatform;
    platformAccountId: string;
    displayName: string;
    handle: string | null;
    avatarUrl: string | null;
    accountType: string;
    scopes: string[];
    pageTasks?: string[];
    accessToken: string;
    refreshToken?: string | null;
    tokenExpiresAt: Date | null;
  },
  options: { intent: "connect" | "reconnect" } = { intent: "connect" },
): Promise<SocialAccountSummary> {
  if (!can(ctx.role, "account:manage")) {
    throw new TenantForbiddenError("You do not have permission to manage social accounts.");
  }
  const integration = getPlatformIntegration(input.platform);
  if (!integration.connection.isImplemented) {
    throw new UnsupportedIntegrationPlatformError();
  }
  await assertOrgMember(db, ctx.organizationId, ctx.userId);

  const aad = buildTokenAad(ctx.organizationId, input.platform);
  const encryptedAccess = encryptToken(input.accessToken, aad);
  const encryptedRefresh = input.refreshToken ? encryptToken(input.refreshToken, aad) : null;
  const now = new Date();

  const existing = await db.socialAccount.findUnique({
    where: {
      organizationId_platform_platformAccountId: {
        organizationId: ctx.organizationId,
        platform: input.platform,
        platformAccountId: input.platformAccountId,
      },
    },
    select: { id: true, mode: true, status: true },
  });

  if (existing && existing.mode === ConnectionMode.LIVE) {
    if (existing.status === SocialAccountStatus.ACTIVE && options.intent === "connect") {
      throw new DuplicateSocialAccountError();
    }

    const updated = await db.socialAccount.updateMany({
      where: scopeRecordByOrg(ctx, existing.id),
      data: {
        displayName: input.displayName,
        handle: input.handle,
        avatarUrl: input.avatarUrl,
        accountType: input.accountType,
        status: SocialAccountStatus.ACTIVE,
        scopes: input.scopes,
        ...(input.pageTasks !== undefined ? { pageTasks: input.pageTasks } : {}),
        connectedById: ctx.userId,
        accessTokenEnc: encryptedAccess.ciphertext,
        refreshTokenEnc: encryptedRefresh?.ciphertext ?? null,
        encryptionKeyVersion: encryptedAccess.keyVersion,
        tokenExpiresAt: input.tokenExpiresAt,
        lastVerifiedAt: now,
        lastError: null,
      },
    });
    assertAffectedCount(updated, "Social account");
    return getSocialAccountById(db, ctx, existing.id);
  }

  return db.socialAccount.create({
    data: {
      organizationId: ctx.organizationId,
      platform: input.platform,
      mode: ConnectionMode.LIVE,
      platformAccountId: input.platformAccountId,
      displayName: input.displayName,
      handle: input.handle,
      avatarUrl: input.avatarUrl,
      accountType: input.accountType,
      status: SocialAccountStatus.ACTIVE,
      scopes: input.scopes,
      pageTasks: input.pageTasks ?? [],
      connectedById: ctx.userId,
      accessTokenEnc: encryptedAccess.ciphertext,
      refreshTokenEnc: encryptedRefresh?.ciphertext ?? null,
      encryptionKeyVersion: encryptedAccess.keyVersion,
      tokenExpiresAt: input.tokenExpiresAt,
      lastVerifiedAt: now,
      lastError: null,
    },
    select: SOCIAL_ACCOUNT_SELECT,
  });
}

type ConnectionVerifiers = PlatformVerifyOverrides;

/**
 * Re-verifies an existing connected social account through its platform adapter.
 * Marks revoked/expired credentials as `REAUTH_REQUIRED` and clears the invalid token.
 */
export async function verifySocialAccountConnection(
  db: Db,
  ctx: TenantContext,
  accountId: string,
  verifiers: ConnectionVerifiers = {},
): Promise<SocialAccountSummary> {
  if (!can(ctx.role, "account:manage")) {
    throw new TenantForbiddenError("You do not have permission to manage social accounts.");
  }

  const record = assertTenantRecord(
    await db.socialAccount.findFirst({
      where: scopeByOrg(ctx, { id: accountId, mode: ConnectionMode.LIVE }),
      select: {
        id: true,
        organizationId: true,
        platform: true,
        platformAccountId: true,
        accessTokenEnc: true,
        tokenExpiresAt: true,
        createdAt: true,
      },
    }),
    "Social account",
  );

  const integration = getPlatformIntegration(record.platform);
  if (!integration.capabilities.verifyImplemented) {
    throw new UnsupportedIntegrationPlatformError();
  }

  if (!record.accessTokenEnc) {
    await db.socialAccount.updateMany({
      where: scopeRecordByOrg(ctx, record.id),
      data: {
        status: SocialAccountStatus.REAUTH_REQUIRED,
        lastError: "Authorization token is missing. Please reconnect this account.",
      },
    });
    return getSocialAccountById(db, ctx, record.id);
  }

  const aad = buildTokenAad(record.organizationId, record.platform);
  let accessToken: string;
  try {
    accessToken = decryptToken(record.accessTokenEnc, aad);
  } catch {
    await db.socialAccount.updateMany({
      where: scopeRecordByOrg(ctx, record.id),
      data: {
        status: SocialAccountStatus.REAUTH_REQUIRED,
        accessTokenEnc: null,
        encryptionKeyVersion: null,
        lastError: "Stored credentials could not be decrypted. Please reconnect.",
      },
    });
    return getSocialAccountById(db, ctx, record.id);
  }

  try {
    const verified = await integration.verifyAccount(
      {
        platformAccountId: record.platformAccountId,
        accessToken,
        tokenExpiresAt: record.tokenExpiresAt,
        createdAt: record.createdAt,
      },
      verifiers,
    );

    const encryptedRefresh = verified.refreshedToken
      ? encryptToken(verified.refreshedToken.accessToken, aad)
      : null;

    await db.socialAccount.updateMany({
      where: scopeRecordByOrg(ctx, record.id),
      data: {
        displayName: verified.displayName,
        handle: verified.handle,
        avatarUrl: verified.avatarUrl,
        accountType: verified.accountType,
        status: SocialAccountStatus.ACTIVE,
        lastVerifiedAt: new Date(),
        lastError: null,
        ...(encryptedRefresh
          ? {
              accessTokenEnc: encryptedRefresh.ciphertext,
              encryptionKeyVersion: encryptedRefresh.keyVersion,
            }
          : {}),
        ...(verified.refreshedToken?.expiresAt
          ? { tokenExpiresAt: verified.refreshedToken.expiresAt }
          : {}),
      },
    });
  } catch (error) {
    if (error instanceof PlatformUnsupportedOperationError) {
      throw new UnsupportedIntegrationPlatformError();
    }
    if (error instanceof MetaTokenInvalidError || error instanceof PlatformTokenInvalidError) {
      await db.socialAccount.updateMany({
        where: scopeRecordByOrg(ctx, record.id),
        data: {
          status: SocialAccountStatus.REAUTH_REQUIRED,
          accessTokenEnc: null,
          refreshTokenEnc: null,
          encryptionKeyVersion: null,
          tokenExpiresAt: null,
          lastError: error.message,
        },
      });
      return getSocialAccountById(db, ctx, record.id);
    }
    throw error;
  }

  return getSocialAccountById(db, ctx, record.id);
}

/**
 * Securely disconnects a workspace social account by revoking stored credentials
 * without deleting historical posts, targets, analytics, or organization data.
 */
export async function disconnectSocialAccount(
  db: Db,
  ctx: TenantContext,
  accountId: string,
): Promise<SocialAccountSummary> {
  if (!can(ctx.role, "account:manage")) {
    throw new TenantForbiddenError("You do not have permission to manage social accounts.");
  }

  const result = await db.socialAccount.updateMany({
    where: scopeByOrg(ctx, { id: accountId, mode: ConnectionMode.LIVE }),
    data: {
      status: SocialAccountStatus.REVOKED,
      accessTokenEnc: null,
      refreshTokenEnc: null,
      tokenExpiresAt: null,
      encryptionKeyVersion: null,
      lastError: null,
    },
  });
  assertAffectedCount(result, "Social account");
  return getSocialAccountById(db, ctx, accountId);
}
