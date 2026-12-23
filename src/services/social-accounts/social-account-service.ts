import "server-only";
import { ConnectionMode, SocialAccountStatus } from "@/generated/prisma/enums";
import type { Platform, Prisma, PrismaClient } from "@/generated/prisma/client";
import { isDemoModeAllowed } from "@/config/env";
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
import { slugify } from "@/services/workspace/slug";

type Db = PrismaClient | Prisma.TransactionClient;

export class DemoModeDisabledError extends Error {
  constructor() {
    super("Demo Mode is disabled in this environment.");
    this.name = "DemoModeDisabledError";
  }
}

export class DuplicateSocialAccountError extends Error {
  constructor() {
    super("A demo account with this platform and handle already exists in this workspace.");
    this.name = "DuplicateSocialAccountError";
  }
}

export class SocialAccountInUseError extends Error {
  constructor() {
    super(
      "This account is referenced by existing posts or analytics records and cannot be deleted. Deactivate it instead.",
    );
    this.name = "SocialAccountInUseError";
  }
}

/**
 * Safe projection that excludes OAuth token columns and internal uniqueness keys
 * (`platformAccountId`) from every service return value.
 */
export const SOCIAL_ACCOUNT_SELECT = {
  id: true,
  organizationId: true,
  platform: true,
  mode: true,
  displayName: true,
  handle: true,
  status: true,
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

/**
 * Builds an internal DB-only uniqueness key for demo accounts so the existing
 * `@@unique([organizationId, platform, platformAccountId])` constraint prevents
 * duplicate demo entries without inventing external provider account IDs.
 */
export function buildDemoAccountKey(displayName: string, handle: string | null): string {
  if (handle) {
    return `demo:handle:${handle.trim().replace(/^@+/, "").toLowerCase()}`;
  }
  return `demo:name:${slugify(displayName)}`;
}

function isPrismaCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}

export async function listSocialAccounts(db: Db, ctx: TenantContext): Promise<SocialAccountSummary[]> {
  if (!can(ctx.role, "read")) {
    throw new TenantForbiddenError();
  }
  return db.socialAccount.findMany({
    where: scopeByOrg(ctx),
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

export async function countActiveSocialAccountsByMode(
  db: Db,
  ctx: Pick<TenantContext, "organizationId" | "role">,
): Promise<{ demo: number; live: number; total: number }> {
  if (!can(ctx.role, "read")) {
    throw new TenantForbiddenError();
  }
  const [demo, live] = await Promise.all([
    db.socialAccount.count({
      where: scopeByOrg(ctx, { status: SocialAccountStatus.ACTIVE, mode: ConnectionMode.DEMO }),
    }),
    db.socialAccount.count({
      where: scopeByOrg(ctx, { status: SocialAccountStatus.ACTIVE, mode: ConnectionMode.LIVE }),
    }),
  ]);
  return { demo, live, total: demo + live };
}

export async function createDemoSocialAccount(
  db: Db,
  ctx: TenantContext,
  input: { platform: Platform; displayName: string; handle: string | null },
  options?: { demoModeAllowed?: boolean },
): Promise<SocialAccountSummary> {
  if (!can(ctx.role, "account:manage")) {
    throw new TenantForbiddenError("You do not have permission to manage social accounts.");
  }
  const allowed = options?.demoModeAllowed ?? isDemoModeAllowed();
  if (!allowed) {
    throw new DemoModeDisabledError();
  }
  await assertOrgMember(db, ctx.organizationId, ctx.userId);

  try {
    return await db.socialAccount.create({
      data: {
        organizationId: ctx.organizationId,
        platform: input.platform,
        mode: ConnectionMode.DEMO,
        status: SocialAccountStatus.ACTIVE,
        platformAccountId: buildDemoAccountKey(input.displayName, input.handle),
        displayName: input.displayName,
        handle: input.handle,
        scopes: [],
        connectedById: ctx.userId,
        accessTokenEnc: null,
        refreshTokenEnc: null,
        tokenExpiresAt: null,
        encryptionKeyVersion: null,
      },
      select: SOCIAL_ACCOUNT_SELECT,
    });
  } catch (error) {
    if (isPrismaCode(error, "P2002")) {
      throw new DuplicateSocialAccountError();
    }
    throw error;
  }
}

export async function updateSocialAccount(
  db: Db,
  ctx: TenantContext,
  input: { accountId: string; displayName: string; handle: string | null },
): Promise<SocialAccountSummary> {
  if (!can(ctx.role, "account:manage")) {
    throw new TenantForbiddenError("You do not have permission to manage social accounts.");
  }
  const existing = assertTenantRecord(
    await db.socialAccount.findFirst({
      where: scopeRecordByOrg(ctx, input.accountId),
      select: { id: true, mode: true },
    }),
    "Social account",
  );

  try {
    const result = await db.socialAccount.updateMany({
      where: scopeRecordByOrg(ctx, existing.id),
      data: {
        displayName: input.displayName,
        handle: input.handle,
        ...(existing.mode === ConnectionMode.DEMO
          ? { platformAccountId: buildDemoAccountKey(input.displayName, input.handle) }
          : {}),
      },
    });
    assertAffectedCount(result, "Social account");
  } catch (error) {
    if (isPrismaCode(error, "P2002")) {
      throw new DuplicateSocialAccountError();
    }
    throw error;
  }

  return getSocialAccountById(db, ctx, existing.id);
}

export async function setSocialAccountStatus(
  db: Db,
  ctx: TenantContext,
  input: { accountId: string; status: "ACTIVE" | "DISABLED" },
): Promise<SocialAccountSummary> {
  if (!can(ctx.role, "account:manage")) {
    throw new TenantForbiddenError("You do not have permission to manage social accounts.");
  }
  const result = await db.socialAccount.updateMany({
    where: scopeRecordByOrg(ctx, input.accountId),
    data: {
      status: input.status === "ACTIVE" ? SocialAccountStatus.ACTIVE : SocialAccountStatus.DISABLED,
    },
  });
  assertAffectedCount(result, "Social account");
  return getSocialAccountById(db, ctx, input.accountId);
}

export async function deleteSocialAccount(
  db: Db,
  ctx: TenantContext,
  accountId: string,
): Promise<void> {
  if (!can(ctx.role, "account:manage")) {
    throw new TenantForbiddenError("You do not have permission to manage social accounts.");
  }

  // Verify ownership first so foreign account IDs always yield TenantNotFoundError
  // without leaking whether the record is referenced by posts or analytics.
  const existing = assertTenantRecord(
    await db.socialAccount.findFirst({
      where: scopeRecordByOrg(ctx, accountId),
      select: { id: true },
    }),
    "Social account",
  );

  const [targetCount, analyticsCount] = await Promise.all([
    db.postTarget.count({
      where: { organizationId: ctx.organizationId, socialAccountId: existing.id },
    }),
    db.analyticsSnapshot.count({
      where: { organizationId: ctx.organizationId, socialAccountId: existing.id },
    }),
  ]);

  if (targetCount > 0 || analyticsCount > 0) {
    throw new SocialAccountInUseError();
  }

  try {
    const result = await db.socialAccount.deleteMany({
      where: scopeRecordByOrg(ctx, existing.id),
    });
    assertAffectedCount(result, "Social account");
  } catch (error) {
    if (isPrismaCode(error, "P2003")) {
      throw new SocialAccountInUseError();
    }
    throw error;
  }
}
