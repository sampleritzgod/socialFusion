"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ACTIVE_ORG_COOKIE, requireUser } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { createWorkspaceSchema, switchWorkspaceSchema } from "@/schemas/workspace";
import { createOrganizationWithOwner, getMembershipRole } from "@/services/workspace/workspace-service";
import type { FormState } from "@/types/form";

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

async function rememberActiveOrg(organizationId: string) {
  (await cookies()).set(ACTIVE_ORG_COOKIE, organizationId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

export async function createWorkspaceAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = { name: field(formData, "name") };
  const parsed = createWorkspaceSchema.safeParse(raw);
  if (!parsed.success) {
    return { fieldErrors: z.flattenError(parsed.error).fieldErrors, values: raw };
  }

  const org = await createOrganizationWithOwner(getDb(), user.id, parsed.data.name);
  await rememberActiveOrg(org.id);
  revalidatePath("/dashboard");
  revalidatePath("/accounts");
  revalidatePath("/posts");
  revalidatePath("/media");
  revalidatePath("/calendar");
  return { ok: true };
}

export async function switchWorkspaceAction(formData: FormData) {
  const user = await requireUser();
  const parsed = switchWorkspaceSchema.safeParse({ organizationId: field(formData, "organizationId") });
  if (!parsed.success) return;

  // Never trust the id: only switch to organizations the user belongs to.
  const role = await getMembershipRole(getDb(), user.id, parsed.data.organizationId);
  if (!role) return;
  await rememberActiveOrg(parsed.data.organizationId);
  revalidatePath("/dashboard");
  revalidatePath("/accounts");
  revalidatePath("/posts");
  revalidatePath("/media");
  revalidatePath("/calendar");
}
