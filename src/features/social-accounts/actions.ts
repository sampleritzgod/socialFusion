"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireTenantContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import {
  createDemoSocialAccountSchema,
  deleteSocialAccountSchema,
  toggleSocialAccountStatusSchema,
  updateSocialAccountSchema,
} from "@/schemas/social-account";
import {
  createDemoSocialAccount,
  deleteSocialAccount,
  DemoModeDisabledError,
  DuplicateSocialAccountError,
  setSocialAccountStatus,
  SocialAccountInUseError,
  updateSocialAccount,
} from "@/services/social-accounts/social-account-service";
import type { FormState } from "@/types/form";

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function logUnexpectedError(action: string, error: unknown) {
  const name = error instanceof Error ? error.name : "UnknownError";
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code)
      : undefined;
  console.error(`${action} failed`, { name, code });
}

function mapDomainError(error: unknown, fallback: string): FormState {
  if (error instanceof DemoModeDisabledError) {
    return { message: error.message };
  }
  if (error instanceof DuplicateSocialAccountError) {
    return { message: error.message };
  }
  if (error instanceof SocialAccountInUseError) {
    return { message: error.message };
  }
  if (error instanceof TenantForbiddenError) {
    return { message: "You do not have permission to manage social accounts in this workspace." };
  }
  if (error instanceof TenantNotFoundError) {
    return { message: "Social account not found in the active workspace." };
  }
  return { message: fallback };
}

function revalidateAccountPages() {
  revalidatePath("/accounts");
  revalidatePath("/dashboard");
}

async function resolveManageContext() {
  const ctx = await requireTenantContext();
  if (!can(ctx.role, "account:manage")) {
    throw new TenantForbiddenError("You do not have permission to manage social accounts.");
  }
  return { userId: ctx.userId, organizationId: ctx.organizationId, role: ctx.role };
}

export async function createDemoSocialAccountAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  let ctx;
  try {
    ctx = await resolveManageContext();
  } catch (error) {
    if (error instanceof TenantNotFoundError) {
      return { message: "Create or select a workspace before adding social accounts." };
    }
    if (error instanceof TenantForbiddenError) {
      return { message: "You do not have permission to manage social accounts in this workspace." };
    }
    throw error;
  }

  const raw = {
    platform: field(formData, "platform"),
    displayName: field(formData, "displayName"),
    handle: field(formData, "handle"),
  };
  const parsed = createDemoSocialAccountSchema.safeParse(raw);
  if (!parsed.success) {
    return { fieldErrors: z.flattenError(parsed.error).fieldErrors, values: raw };
  }

  try {
    await createDemoSocialAccount(getDb(), ctx, parsed.data);
  } catch (error) {
    if (
      error instanceof DemoModeDisabledError ||
      error instanceof DuplicateSocialAccountError ||
      error instanceof TenantForbiddenError
    ) {
      return { ...mapDomainError(error, "We couldn't add this demo account."), values: raw };
    }
    logUnexpectedError("createDemoSocialAccountAction", error);
    return { message: "We couldn't add this demo account. Please try again.", values: raw };
  }

  revalidateAccountPages();
  return { ok: true };
}

export async function updateSocialAccountAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  let ctx;
  try {
    ctx = await resolveManageContext();
  } catch (error) {
    if (error instanceof TenantNotFoundError) {
      return { message: "Create or select a workspace first." };
    }
    if (error instanceof TenantForbiddenError) {
      return { message: "You do not have permission to manage social accounts in this workspace." };
    }
    throw error;
  }

  const raw = {
    accountId: field(formData, "accountId"),
    displayName: field(formData, "displayName"),
    handle: field(formData, "handle"),
  };
  const parsed = updateSocialAccountSchema.safeParse(raw);
  if (!parsed.success) {
    return { fieldErrors: z.flattenError(parsed.error).fieldErrors, values: raw };
  }

  try {
    await updateSocialAccount(getDb(), ctx, parsed.data);
  } catch (error) {
    if (
      error instanceof DuplicateSocialAccountError ||
      error instanceof TenantForbiddenError ||
      error instanceof TenantNotFoundError
    ) {
      return { ...mapDomainError(error, "We couldn't update this account."), values: raw };
    }
    logUnexpectedError("updateSocialAccountAction", error);
    return { message: "We couldn't update this account. Please try again.", values: raw };
  }

  revalidateAccountPages();
  return { ok: true };
}

export async function toggleSocialAccountStatusAction(formData: FormData): Promise<FormState> {
  let ctx;
  try {
    ctx = await resolveManageContext();
  } catch (error) {
    if (error instanceof TenantNotFoundError) {
      return { message: "Create or select a workspace first." };
    }
    if (error instanceof TenantForbiddenError) {
      return { message: "You do not have permission to manage social accounts in this workspace." };
    }
    throw error;
  }

  const parsed = toggleSocialAccountStatusSchema.safeParse({
    accountId: field(formData, "accountId"),
    status: field(formData, "status"),
  });
  if (!parsed.success) {
    return { message: "Invalid account status update request." };
  }

  try {
    await setSocialAccountStatus(getDb(), ctx, parsed.data);
  } catch (error) {
    if (error instanceof TenantForbiddenError || error instanceof TenantNotFoundError) {
      return mapDomainError(error, "We couldn't update this account status.");
    }
    logUnexpectedError("toggleSocialAccountStatusAction", error);
    return { message: "We couldn't update this account status. Please try again." };
  }

  revalidateAccountPages();
  return { ok: true };
}

export async function deleteSocialAccountAction(formData: FormData): Promise<FormState> {
  let ctx;
  try {
    ctx = await resolveManageContext();
  } catch (error) {
    if (error instanceof TenantNotFoundError) {
      return { message: "Create or select a workspace first." };
    }
    if (error instanceof TenantForbiddenError) {
      return { message: "You do not have permission to manage social accounts in this workspace." };
    }
    throw error;
  }

  const parsed = deleteSocialAccountSchema.safeParse({
    accountId: field(formData, "accountId"),
  });
  if (!parsed.success) {
    return { message: "Invalid account delete request." };
  }

  try {
    await deleteSocialAccount(getDb(), ctx, parsed.data.accountId);
  } catch (error) {
    if (
      error instanceof SocialAccountInUseError ||
      error instanceof TenantForbiddenError ||
      error instanceof TenantNotFoundError
    ) {
      return mapDomainError(error, "We couldn't delete this account.");
    }
    logUnexpectedError("deleteSocialAccountAction", error);
    return { message: "We couldn't delete this account. Please try again." };
  }

  revalidateAccountPages();
  return { ok: true };
}
