import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import type { OrgRole } from "@/generated/prisma/enums";
import { getDb } from "@/lib/db";
import { can, type Permission } from "@/lib/permissions";
import { parseOrgPreferenceCookie, TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import { countConnectedSocialAccounts } from "@/services/social-accounts/social-account-service";
import { getMembershipRole, listMemberships, pickActiveMembership } from "@/services/workspace/workspace-service";

/**
 * Data Access Layer. Every server-side read of "who is the user / which
 * organization / what role" goes through here — never trust the client.
 * All helpers read request data, so call them from inside a <Suspense>
 * boundary (Cache Components).
 */

export const ACTIVE_ORG_COOKIE = "sf_active_org";

export const getCurrentUser = cache(async () => {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return null;
  // Re-read from the DB so deleted users lose access despite a still-valid JWT.
  return getDb().user.findUnique({ where: { id }, select: { id: true, email: true, name: true, image: true } });
});

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export const getOrgContext = cache(async () => {
  const user = await requireUser();
  const [memberships, cookieStore] = await Promise.all([listMemberships(getDb(), user.id), cookies()]);
  const preferred = parseOrgPreferenceCookie(cookieStore.get(ACTIVE_ORG_COOKIE)?.value);
  const active = pickActiveMembership(memberships, preferred);
  return { user, memberships, active };
});

export const getCachedConnectedAccountCounts = cache(
  async (organizationId: string, role: OrgRole) =>
    countConnectedSocialAccounts(getDb(), { organizationId, role }),
);

/**
 * Non-redirecting tenant context resolver for HTTP Route Handlers so API
 * endpoints can return 401/404 JSON responses instead of redirecting to /login.
 */
export async function getApiTenantContext() {
  const user = await getCurrentUser();
  if (!user) return null;
  const [memberships, cookieStore] = await Promise.all([listMemberships(getDb(), user.id), cookies()]);
  const preferred = parseOrgPreferenceCookie(cookieStore.get(ACTIVE_ORG_COOKIE)?.value);
  const active = pickActiveMembership(memberships, preferred);
  if (!active) {
    return { user, active: null as null };
  }
  return {
    user,
    active,
    userId: user.id,
    organizationId: active.organization.id,
    role: active.role,
  };
}

/**
 * Returns a guaranteed non-null verified tenant context derived strictly from
 * the authenticated session and current PostgreSQL memberships.
 */
export async function requireTenantContext() {
  const ctx = await getOrgContext();
  if (!ctx.active) {
    throw new TenantNotFoundError("Workspace");
  }
  return {
    user: ctx.user,
    userId: ctx.user.id,
    organizationId: ctx.active.organization.id,
    organization: ctx.active.organization,
    role: ctx.active.role,
    memberships: ctx.memberships,
  };
}

/**
 * Verifies access to an explicit organization ID against PostgreSQL membership.
 * Throws TenantNotFoundError when the ID is malformed or the user is not a member
 * so foreign workspace existence is not leaked.
 */
export async function requireOrganizationAccess(organizationId: string, permission?: Permission) {
  const user = await requireUser();
  const validOrgId = parseOrgPreferenceCookie(organizationId);
  if (!validOrgId) {
    throw new TenantNotFoundError("Workspace");
  }
  const role = await getMembershipRole(getDb(), user.id, validOrgId);
  if (!role) {
    throw new TenantNotFoundError("Workspace");
  }
  if (permission && !can(role, permission)) {
    throw new TenantForbiddenError();
  }
  return { user, userId: user.id, organizationId: validOrgId, role };
}

/**
 * Resolves the active organization and enforces a permission. Use in pages,
 * server actions and route handlers that touch organization data.
 */
export async function requireOrgPermission(permission: Permission) {
  const ctx = await getOrgContext();
  if (!ctx.active) redirect("/dashboard");
  if (!can(ctx.active.role, permission)) {
    throw new TenantForbiddenError();
  }
  return {
    user: ctx.user,
    userId: ctx.user.id,
    organizationId: ctx.active.organization.id,
    organization: ctx.active.organization,
    role: ctx.active.role,
  };
}
