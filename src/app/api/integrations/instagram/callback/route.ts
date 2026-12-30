import { NextResponse, type NextRequest } from "next/server";
import { encryptToken } from "@/lib/crypto/token-encryption";
import { requireOrganizationAccess, requireUser } from "@/lib/dal";
import { getDb } from "@/lib/db";
import {
  exchangeInstagramCodeForSystemUserToken,
  extractGranularInstagramTargetIds,
  fetchAssignedInstagramAccounts,
  inspectInstagramAccessToken,
  INSTAGRAM_PUBLISH_REQUIRED_SCOPE,
  resolveAccountScopes,
  UnsupportedInstagramAccountTypeError,
} from "@/services/integrations/instagram-oauth";
import {
  constantTimeEqual,
  consumeOAuthState,
  createOAuthState,
  IG_SELECT_COOKIE,
  OAUTH_NONCE_COOKIE,
  OAuthStateError,
} from "@/services/integrations/oauth-state";

function clearNonce(response: NextResponse) {
  response.cookies.delete({
    name: `${OAUTH_NONCE_COOKIE}_ig`,
    path: "/api/integrations/instagram/callback",
  });
  return response;
}

export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const user = await requireUser();

  const providerError = request.nextUrl.searchParams.get("error");
  if (providerError) {
    return clearNonce(NextResponse.redirect(new URL("/accounts?error=oauth_denied", origin)));
  }

  const code = request.nextUrl.searchParams.get("code");
  const stateParam = request.nextUrl.searchParams.get("state");
  const cookieNonce = request.cookies.get(`${OAUTH_NONCE_COOKIE}_ig`)?.value;

  if (!code || !stateParam || !cookieNonce || !constantTimeEqual(stateParam, cookieNonce)) {
    return clearNonce(NextResponse.redirect(new URL("/accounts?error=invalid_state", origin)));
  }

  const db = getDb();
  let stateRecord;
  try {
    stateRecord = await consumeOAuthState(db, {
      stateToken: stateParam,
      provider: "INSTAGRAM",
      expectedUserId: user.id,
    });
  } catch (err) {
    const codeKey =
      err instanceof OAuthStateError && err.code === "expired_or_replayed"
        ? "expired_state"
        : "invalid_state";
    return clearNonce(NextResponse.redirect(new URL(`/accounts?error=${codeKey}`, origin)));
  }

  try {
    await requireOrganizationAccess(stateRecord.organizationId, "account:manage");
  } catch {
    return clearNonce(NextResponse.redirect(new URL("/accounts?error=forbidden", origin)));
  }

  try {
    const { accessToken, expiresAt: exchangeExpiresAt } =
      await exchangeInstagramCodeForSystemUserToken(code);

    const inspection = await inspectInstagramAccessToken(accessToken);
    const effectiveExpiresAt = inspection.expiresAt ?? exchangeExpiresAt;

    // Do not overwrite or disconnect an existing account when the user declined publish scope.
    if (
      stateRecord.intent === "publish_upgrade" &&
      !inspection.grantedScopes.includes(INSTAGRAM_PUBLISH_REQUIRED_SCOPE)
    ) {
      return clearNonce(
        NextResponse.redirect(new URL("/accounts?error=instagram_publish_scope_denied", origin)),
      );
    }

    const fallbackTargetIds = extractGranularInstagramTargetIds(inspection);

    const accounts = await fetchAssignedInstagramAccounts(accessToken, {
      fallbackTargetIds,
    });

    if (accounts.length === 0) {
      return clearNonce(
        NextResponse.redirect(new URL("/accounts?error=no_instagram_accounts", origin)),
      );
    }

    const accountScopesById: Record<string, string[]> = {};
    for (const account of accounts) {
      accountScopesById[account.platformAccountId] = resolveAccountScopes(
        inspection,
        account.platformAccountId,
      );
    }

    // Store discovered Instagram accounts + SUAT encrypted server-side until user selects one.
    const aad = `${stateRecord.organizationId}:${user.id}:ig_select`;
    const encryptedSelection = encryptToken(
      JSON.stringify({
        scopes: inspection.grantedScopes,
        accountScopesById,
        intent: stateRecord.intent,
        accessToken,
        tokenExpiresAtIso: effectiveExpiresAt ? effectiveExpiresAt.toISOString() : null,
        accounts,
      }),
      aad,
    );

    const { stateToken: selectionToken } = await createOAuthState(db, {
      provider: "INSTAGRAM",
      organizationId: stateRecord.organizationId,
      userId: user.id,
      intent: "ig_select",
      returnTo: "/accounts",
      pendingPayloadEnc: encryptedSelection.ciphertext,
      ttlMinutes: 10,
    });

    const response = clearNonce(
      NextResponse.redirect(new URL("/accounts?ig_select=1", origin)),
    );
    response.cookies.set(IG_SELECT_COOKIE, selectionToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 10,
    });
    return response;
  } catch (err) {
    if (err instanceof UnsupportedInstagramAccountTypeError) {
      return clearNonce(
        NextResponse.redirect(new URL("/accounts?error=instagram_personal_unsupported", origin)),
      );
    }
    console.error("Instagram OAuth callback failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return clearNonce(
      NextResponse.redirect(new URL("/accounts?error=instagram_exchange_failed", origin)),
    );
  }
}
