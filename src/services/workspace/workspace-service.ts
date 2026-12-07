import "server-only";
import { OrgRole } from "@/generated/prisma/enums";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { slugify, withSuffix } from "./slug";

type Db = PrismaClient | Prisma.TransactionClient;

/** Picks an unused slug, appending a random suffix on collision. */
async function uniqueSlug(db: Db, name: string): Promise<string> {
  const base = slugify(name);
  let candidate = base;
  for (let attempt = 0; attempt < 5; attempt++) {
    const taken = await db.organization.findUnique({ where: { slug: candidate }, select: { id: true } });
    if (!taken) return candidate;
    candidate = withSuffix(base);
  }
  throw new Error("Could not allocate a unique workspace slug");
}

/** Creates an organization and makes `userId` its OWNER. Pass a transaction client to compose. */
export async function createOrganizationWithOwner(db: Db, userId: string, name: string) {
  const slug = await uniqueSlug(db, name);
  return db.organization.create({
    data: {
      name,
      slug,
      members: { create: { userId, role: OrgRole.OWNER } },
    },
    select: { id: true, name: true, slug: true },
  });
}

export type MembershipSummary = {
  role: OrgRole;
  organization: { id: string; name: string; slug: string };
};

export async function listMemberships(db: Db, userId: string): Promise<MembershipSummary[]> {
  return db.organizationMember.findMany({
    where: { userId },
    select: { role: true, organization: { select: { id: true, name: true, slug: true } } },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * Tenant gate: returns the user's role in the organization, or null when the
 * user is not a member (callers should treat null as "not found").
 */
export async function getMembershipRole(db: Db, userId: string, organizationId: string): Promise<OrgRole | null> {
  const row = await db.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { role: true },
  });
  return row?.role ?? null;
}

/** Chooses the active membership from a stored preference, falling back to the first. */
export function pickActiveMembership<T extends { organization: { id: string } }>(
  memberships: T[],
  preferredOrgId: string | undefined,
): T | null {
  if (memberships.length === 0) return null;
  return memberships.find((m) => m.organization.id === preferredOrgId) ?? memberships[0];
}
