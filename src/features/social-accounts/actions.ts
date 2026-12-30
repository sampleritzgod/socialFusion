"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTenantContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import {
  confirmFacebookPageSchema,
  confirmInstagramAccountSchema,
  disconnectSocialAccountSchema,
  verifySocialAccountSchema,
} from "@/schemas/social-account";
import {
  FACEBOOK_PUBLISH_REQUIRED_SCOPE,
  FACEBOOK_PUBLISH_REQUIRED_TASK,
  MetaApiError,
  verifyFacebookPageAccess,
  type DiscoveredFacebookPage,
} from "@/services/integrations/facebook-oauth";
import {
  INSTAGRAM_PUBLISH_REQUIRED_SCOPE,
  UnsupportedInstagramAccountTypeError,
  verifyInstagramAccountAccess,
  type DiscoveredInstagramAccount,
} from "@/services/integrations/instagram-oauth";
import {
  consumeOAuthState,
  FB_SELECT_COOKIE,
  IG_SELECT_COOKIE,
  OAuthStateError,
} from "@/services/integrations/oauth-state";
import { decryptToken } from "@/lib/crypto/token-encryption";
import {
  disconnectSocialAccount,
  DuplicateSocialAccountError,
  persistVerifiedLiveSocialAccount,
  UnsupportedIntegrationPlatformError,
  verifySocialAccountConnection,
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

function revalidateAccountPages() {
  revalidatePath("/accounts");
  revalidatePath("/dashboard");
  revalidatePath("/posts");
  revalidatePath("/calendar");
}

async function resolveManageContext() {
  const ctx = await requireTenantContext();
  if (!can(ctx.role, "account:manage")) {
    throw new TenantForbiddenError("You do not have permission to manage social accounts.");
  }
  return { userId: ctx.userId, organizationId: ctx.organizationId, role: ctx.role };
}

type PendingFacebookPayload = {
  scopes: string[];
  intent: "connect" | "reconnect" | "publish_upgrade";
  pages: DiscoveredFacebookPage[];
};

export async function confirmFacebookPageAction(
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

  const parsed = confirmFacebookPageSchema.safeParse({ pageId: field(formData, "pageId") });
  if (!parsed.success) {
    return { message: "Please select a valid Facebook Page." };
  }

  const cookieStore = await cookies();
  const selectionToken = cookieStore.get(FB_SELECT_COOKIE)?.value;
  if (!selectionToken) {
    return { message: "Your Facebook Page selection expired. Please reconnect Facebook." };
  }

  const db = getDb();
  let stateRecord;
  try {
    stateRecord = await consumeOAuthState(db, {
      stateToken: selectionToken,
      provider: "FACEBOOK",
      expectedUserId: ctx.userId,
      expectedOrganizationId: ctx.organizationId,
      expectedIntent: "fb_select",
    });
  } catch (error) {
    cookieStore.delete(FB_SELECT_COOKIE);
    if (error instanceof OAuthStateError) {
      return { message: "Your Facebook Page selection expired or was already used. Please try again." };
    }
    logUnexpectedError("confirmFacebookPageAction.consume", error);
    return { message: "We couldn't complete the Facebook Page connection." };
  }

  cookieStore.delete(FB_SELECT_COOKIE);

  if (!stateRecord.pendingPayloadEnc) {
    return { message: "No Facebook Pages were found in this authorization session." };
  }

  let payload: PendingFacebookPayload;
  try {
    const aad = `${ctx.organizationId}:${ctx.userId}:fb_select`;
    payload = JSON.parse(decryptToken(stateRecord.pendingPayloadEnc, aad)) as PendingFacebookPayload;
  } catch {
    return { message: "Your Facebook Page selection could not be verified. Please reconnect." };
  }

  const selectedPage = payload.pages.find((p) => p.pageId === parsed.data.pageId);
  if (!selectedPage) {
    return { message: "The selected Facebook Page is not authorized in this session." };
  }

  if (payload.intent === "publish_upgrade") {
    if (!payload.scopes.includes(FACEBOOK_PUBLISH_REQUIRED_SCOPE)) {
      return {
        message:
          "Facebook did not grant pages_manage_posts permission. Your existing connection was preserved unchanged. Try enabling publishing again and approve the posting permission.",
      };
    }
    if (!selectedPage.tasks.includes(FACEBOOK_PUBLISH_REQUIRED_TASK)) {
      return {
        message:
          "Your Facebook role on this Page does not include CREATE_CONTENT capability required for publishing. Your existing connection was preserved unchanged.",
      };
    }
  }

  try {
    // Verify the Page directly with Meta Graph API before marking it connected.
    const verified = await verifyFacebookPageAccess(
      selectedPage.pageId,
      selectedPage.pageAccessToken,
    );

    await persistVerifiedLiveSocialAccount(
      db,
      ctx,
      {
        platform: "FACEBOOK",
        platformAccountId: verified.pageId,
        displayName: verified.name,
        handle: verified.username,
        avatarUrl: verified.avatarUrl,
        accountType: verified.category ?? "PAGE",
        scopes: payload.scopes,
        pageTasks: selectedPage.tasks,
        accessToken: selectedPage.pageAccessToken,
        // Long-lived Page tokens issued via a long-lived user token do not carry a fixed expiry.
        tokenExpiresAt: null,
      },
      { intent: payload.intent === "connect" ? "connect" : "reconnect" },
    );
  } catch (error) {
    if (error instanceof DuplicateSocialAccountError) {
      return { message: error.message };
    }
    if (error instanceof MetaApiError) {
      return { message: "Meta rejected verification of this Facebook Page. Please try reconnecting." };
    }
    logUnexpectedError("confirmFacebookPageAction.persist", error);
    return { message: "We couldn't save the Facebook Page connection. Please try again." };
  }

  revalidateAccountPages();
  redirect(
    payload.intent === "publish_upgrade"
      ? "/accounts?connected=facebook_publish"
      : "/accounts?connected=facebook",
  );
}

export async function cancelFacebookPageSelectionAction() {
  (await cookies()).delete(FB_SELECT_COOKIE);
  redirect("/accounts");
}

type PendingInstagramPayload = {
  scopes: string[];
  accountScopesById?: Record<string, string[]>;
  intent: "connect" | "reconnect" | "publish_upgrade";
  accessToken: string;
  tokenExpiresAtIso: string | null;
  accounts: DiscoveredInstagramAccount[];
};

export async function confirmInstagramAccountAction(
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

  const parsed = confirmInstagramAccountSchema.safeParse({
    accountId: field(formData, "accountId"),
  });
  if (!parsed.success) {
    return { message: "Please select a valid Instagram account." };
  }

  const cookieStore = await cookies();
  const selectionToken = cookieStore.get(IG_SELECT_COOKIE)?.value;
  if (!selectionToken) {
    return { message: "Your Instagram account selection expired. Please reconnect Instagram." };
  }

  const db = getDb();
  let stateRecord;
  try {
    stateRecord = await consumeOAuthState(db, {
      stateToken: selectionToken,
      provider: "INSTAGRAM",
      expectedUserId: ctx.userId,
      expectedOrganizationId: ctx.organizationId,
      expectedIntent: "ig_select",
    });
  } catch (error) {
    cookieStore.delete(IG_SELECT_COOKIE);
    if (error instanceof OAuthStateError) {
      return {
        message: "Your Instagram account selection expired or was already used. Please try again.",
      };
    }
    logUnexpectedError("confirmInstagramAccountAction.consume", error);
    return { message: "We couldn't complete the Instagram account connection." };
  }

  cookieStore.delete(IG_SELECT_COOKIE);

  if (!stateRecord.pendingPayloadEnc) {
    return { message: "No Instagram accounts were found in this authorization session." };
  }

  let payload: PendingInstagramPayload;
  try {
    const aad = `${ctx.organizationId}:${ctx.userId}:ig_select`;
    payload = JSON.parse(
      decryptToken(stateRecord.pendingPayloadEnc, aad),
    ) as PendingInstagramPayload;
  } catch {
    return { message: "Your Instagram account selection could not be verified. Please reconnect." };
  }

  const selectedAccount = payload.accounts.find(
    (a) => a.platformAccountId === parsed.data.accountId,
  );
  if (!selectedAccount) {
    return { message: "The selected Instagram account is not authorized in this session." };
  }

  const effectiveScopes =
    payload.accountScopesById?.[selectedAccount.platformAccountId] ?? payload.scopes;

  if (
    payload.intent === "publish_upgrade" &&
    !effectiveScopes.includes(INSTAGRAM_PUBLISH_REQUIRED_SCOPE)
  ) {
    return {
      message:
        "Instagram did not grant publishing permission (instagram_content_publish). Your existing connection was preserved unchanged. Try enabling publishing again and approve the permission.",
    };
  }

  try {
    const verified = await verifyInstagramAccountAccess(
      selectedAccount.platformAccountId,
      payload.accessToken,
    );

    const parsedExpiry = payload.tokenExpiresAtIso ? new Date(payload.tokenExpiresAtIso) : null;
    const tokenExpiresAt =
      parsedExpiry && !Number.isNaN(parsedExpiry.getTime()) ? parsedExpiry : null;

    await persistVerifiedLiveSocialAccount(
      db,
      ctx,
      {
        platform: "INSTAGRAM",
        platformAccountId: verified.platformAccountId,
        displayName: verified.displayName,
        handle: verified.username,
        avatarUrl: verified.avatarUrl,
        accountType: verified.accountType,
        scopes: effectiveScopes,
        accessToken: payload.accessToken,
        tokenExpiresAt,
      },
      { intent: payload.intent === "connect" ? "connect" : "reconnect" },
    );
  } catch (error) {
    if (error instanceof UnsupportedInstagramAccountTypeError) {
      return { message: error.message };
    }
    if (error instanceof DuplicateSocialAccountError) {
      return { message: error.message };
    }
    if (error instanceof MetaApiError) {
      return {
        message: "Meta rejected verification of this Instagram account. Please try reconnecting.",
      };
    }
    logUnexpectedError("confirmInstagramAccountAction.persist", error);
    return { message: "We couldn't save the Instagram account connection. Please try again." };
  }

  revalidateAccountPages();
  redirect(
    payload.intent === "publish_upgrade"
      ? "/accounts?connected=instagram_publish"
      : "/accounts?connected=instagram",
  );
}

export async function cancelInstagramAccountSelectionAction() {
  (await cookies()).delete(IG_SELECT_COOKIE);
  redirect("/accounts");
}

export async function verifySocialAccountAction(formData: FormData): Promise<FormState> {
  let ctx;
  try {
    ctx = await resolveManageContext();
  } catch (error) {
    if (error instanceof TenantNotFoundError) {
      return { message: "Create or select a workspace first." };
    }
    if (error instanceof TenantForbiddenError) {
      return { message: "You do not have permission to verify social accounts." };
    }
    throw error;
  }

  const parsed = verifySocialAccountSchema.safeParse({
    accountId: field(formData, "accountId"),
  });
  if (!parsed.success) {
    return { message: "Invalid account verification request." };
  }

  try {
    await verifySocialAccountConnection(getDb(), ctx, parsed.data.accountId);
  } catch (error) {
    if (error instanceof TenantNotFoundError) {
      return { message: "Social account not found in the active workspace." };
    }
    if (error instanceof TenantForbiddenError) {
      return { message: "You do not have permission to verify social accounts." };
    }
    if (error instanceof UnsupportedIntegrationPlatformError) {
      return { message: error.message };
    }
    if (error instanceof MetaApiError) {
      return { message: error.message };
    }
    logUnexpectedError("verifySocialAccountAction", error);
    return { message: "We couldn't verify this account right now. Please try again." };
  }

  revalidateAccountPages();
  return { ok: true };
}

export async function disconnectSocialAccountAction(formData: FormData): Promise<FormState> {
  let ctx;
  try {
    ctx = await resolveManageContext();
  } catch (error) {
    if (error instanceof TenantNotFoundError) {
      return { message: "Create or select a workspace first." };
    }
    if (error instanceof TenantForbiddenError) {
      return { message: "You do not have permission to disconnect social accounts." };
    }
    throw error;
  }

  const parsed = disconnectSocialAccountSchema.safeParse({
    accountId: field(formData, "accountId"),
  });
  if (!parsed.success) {
    return { message: "Invalid disconnect request." };
  }

  try {
    await disconnectSocialAccount(getDb(), ctx, parsed.data.accountId);
  } catch (error) {
    if (error instanceof TenantNotFoundError) {
      return { message: "Social account not found in the active workspace." };
    }
    if (error instanceof TenantForbiddenError) {
      return { message: "You do not have permission to disconnect social accounts." };
    }
    logUnexpectedError("disconnectSocialAccountAction", error);
    return { message: "We couldn't disconnect this account. Please try again." };
  }

  revalidateAccountPages();
  return { ok: true };
}
