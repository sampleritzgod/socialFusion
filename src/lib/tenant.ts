import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { OrgRole } from "@/generated/prisma/enums";
import { getMembershipRole } from "@/services/workspace/workspace-service";

type Db = PrismaClient | Prisma.TransactionClient;

/** Verified server-side tenant context. Never construct from raw client input. */
export type TenantContext = {
  userId: string;
  organizationId: string;
  role: OrgRole;
};

const ORG_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

/** Consistent not-found error so inaccessible foreign tenant records do not leak existence. */
export class TenantNotFoundError extends Error {
  constructor(entity = "Record") {
    super(`${entity} not found`);
    this.name = "TenantNotFoundError";
  }
}

export class TenantForbiddenError extends Error {
  constructor(message = "Forbidden") {
    super(message);
    this.name = "TenantForbiddenError";
  }
}

/** Validates an untrusted organization ID preference (cookie or input). */
export function parseOrgPreferenceCookie(raw: string | undefined): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!ORG_ID_PATTERN.test(trimmed)) return undefined;
  return trimmed;
}

/**
 * Forces `organizationId` from verified tenant context onto any Prisma `where` filter.
 * Placed last so caller-supplied properties can never override the tenant scope.
 */
export function scopeByOrg<T extends Record<string, unknown>>(
  ctx: Pick<TenantContext, "organizationId">,
  where?: T,
): T & { organizationId: string } {
  return { ...(where ?? ({} as T)), organizationId: ctx.organizationId };
}

/** Scopes a single-record lookup, update, or delete predicate to the verified organization. */
export function scopeRecordByOrg(
  ctx: Pick<TenantContext, "organizationId">,
  id: string,
): { id: string; organizationId: string } {
  return { id, organizationId: ctx.organizationId };
}

/** Asserts a tenant-scoped query returned a record, otherwise throws TenantNotFoundError. */
export function assertTenantRecord<T>(record: T | null | undefined, entity = "Record"): T {
  if (record === null || record === undefined) {
    throw new TenantNotFoundError(entity);
  }
  return record;
}

/** Asserts a tenant-scoped updateMany/deleteMany affected at least one row. */
export function assertAffectedCount(result: { count: number }, entity = "Record"): void {
  if (result.count === 0) {
    throw new TenantNotFoundError(entity);
  }
}

/**
 * Verifies a user is a current member of the target organization.
 * Use before writing user-reference columns (`authorId`, `uploadedById`,
 * `requestedById`, `reviewerId`, `connectedById`).
 */
export async function assertOrgMember(db: Db, organizationId: string, userId: string): Promise<OrgRole> {
  const role = await getMembershipRole(db, userId, organizationId);
  if (!role) {
    throw new TenantForbiddenError("User is not a member of this workspace");
  }
  return role;
}

/** Ensures every referenced SocialAccount ID belongs to the verified organization. */
export async function assertOrgSocialAccounts(
  db: Db,
  ctx: Pick<TenantContext, "organizationId">,
  socialAccountIds: readonly string[],
): Promise<void> {
  const uniqueIds = [...new Set(socialAccountIds)];
  if (uniqueIds.length === 0) return;

  const count = await db.socialAccount.count({
    where: {
      organizationId: ctx.organizationId,
      id: { in: uniqueIds },
    },
  });
  if (count !== uniqueIds.length) {
    throw new TenantNotFoundError("Social account");
  }
}

/** Ensures every referenced Media ID belongs to the verified organization. */
export async function assertOrgMedia(
  db: Db,
  ctx: Pick<TenantContext, "organizationId">,
  mediaIds: readonly string[],
): Promise<void> {
  const uniqueIds = [...new Set(mediaIds)];
  if (uniqueIds.length === 0) return;

  const count = await db.media.count({
    where: {
      organizationId: ctx.organizationId,
      id: { in: uniqueIds },
    },
  });
  if (count !== uniqueIds.length) {
    throw new TenantNotFoundError("Media");
  }
}
