import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getDb } from "@/lib/db";
import { can, type Permission } from "@/lib/permissions";
import { listMemberships, pickActiveMembership } from "@/services/workspace/workspace-service";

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
  const memberships = await listMemberships(getDb(), user.id);
  const preferred = (await cookies()).get(ACTIVE_ORG_COOKIE)?.value;
  const active = pickActiveMembership(memberships, preferred);
  return { user, memberships, active };
});

/**
 * Resolves the active organization and enforces a permission. Use in pages,
 * server actions and route handlers that touch organization data.
 */
export async function requireOrgPermission(permission: Permission) {
  const ctx = await getOrgContext();
  if (!ctx.active) redirect("/dashboard");
  if (!can(ctx.active.role, permission)) {
    throw new Error("Forbidden");
  }
  return { user: ctx.user, organization: ctx.active.organization, role: ctx.active.role };
}
