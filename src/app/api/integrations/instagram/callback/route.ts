import { NextResponse, type NextRequest } from "next/server";
import { requireOrganizationAccess, requireUser } from "@/lib/dal";
import { getDb } from "@/lib/db";
import {
  exchangeInstagramCodeForLongLivedToken,
  INSTAGRAM_PUBLISH_REQUIRED_SCOPE,
  UnsupportedInstagramAccountTypeError,
  verifyInstagramProfessionalProfile,
} from "@/services/integrations/instagram-oauth";
import {
  constantTimeEqual,
  consumeOAuthState,
  OAUTH_NONCE_COOKIE,
  OAuthStateError,
} from "@/services/integrations/oauth-state";
import {
  DuplicateSocialAccountError,
  persistVerifiedLiveSocialAccount,
} from "@/services/social-accounts/social-account-service";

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

  let verifiedAccess;
  try {
    verifiedAccess = await requireOrganizationAccess(stateRecord.organizationId, "account:manage");
  } catch {
    return clearNonce(NextResponse.redirect(new URL("/accounts?error=forbidden", origin)));
  }

  try {
    const { accessToken, expiresAt, grantedScopes } =
      await exchangeInstagramCodeForLongLivedToken(code);

    // Do not overwrite or disconnect an existing account when the user declined publish scope.
    if (
      stateRecord.intent === "publish_upgrade" &&
      !grantedScopes.includes(INSTAGRAM_PUBLISH_REQUIRED_SCOPE)
    ) {
      return clearNonce(
        NextResponse.redirect(new URL("/accounts?error=instagram_publish_scope_denied", origin)),
      );
    }

    const profile = await verifyInstagramProfessionalProfile(accessToken);

    await persistVerifiedLiveSocialAccount(
      db,
      {
        userId: user.id,
        organizationId: stateRecord.organizationId,
        role: verifiedAccess.role,
      },
      {
        platform: "INSTAGRAM",
        platformAccountId: profile.platformAccountId,
        displayName: profile.displayName,
        handle: profile.username,
        avatarUrl: profile.avatarUrl,
        accountType: profile.accountType,
        scopes: grantedScopes,
        accessToken,
        tokenExpiresAt: expiresAt,
      },
      { intent: stateRecord.intent === "connect" ? "connect" : "reconnect" },
    );

    const successFlag =
      stateRecord.intent === "publish_upgrade" ? "instagram_publish" : "instagram";
    return clearNonce(NextResponse.redirect(new URL(`/accounts?connected=${successFlag}`, origin)));
  } catch (err) {
    if (err instanceof UnsupportedInstagramAccountTypeError) {
      return clearNonce(
        NextResponse.redirect(new URL("/accounts?error=instagram_personal_unsupported", origin)),
      );
    }
    if (err instanceof DuplicateSocialAccountError) {
      return clearNonce(
        NextResponse.redirect(new URL("/accounts?error=duplicate_account", origin)),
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
