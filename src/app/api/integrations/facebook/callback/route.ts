import { NextResponse, type NextRequest } from "next/server";
import { requireOrganizationAccess, requireUser } from "@/lib/dal";
import { encryptToken } from "@/lib/crypto/token-encryption";
import { getDb } from "@/lib/db";
import {
  exchangeFacebookCodeForLongLivedUserToken,
  FACEBOOK_PUBLISH_REQUIRED_SCOPE,
  fetchFacebookGrantedScopes,
  fetchManageableFacebookPages,
} from "@/services/integrations/facebook-oauth";
import {
  constantTimeEqual,
  consumeOAuthState,
  createOAuthState,
  FB_SELECT_COOKIE,
  OAUTH_NONCE_COOKIE,
  OAuthStateError,
} from "@/services/integrations/oauth-state";

function clearNonce(response: NextResponse) {
  response.cookies.delete({
    name: `${OAUTH_NONCE_COOKIE}_fb`,
    path: "/api/integrations/facebook/callback",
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
  const cookieNonce = request.cookies.get(`${OAUTH_NONCE_COOKIE}_fb`)?.value;

  if (!code || !stateParam || !cookieNonce || !constantTimeEqual(stateParam, cookieNonce)) {
    return clearNonce(NextResponse.redirect(new URL("/accounts?error=invalid_state", origin)));
  }

  const db = getDb();
  let stateRecord;
  try {
    stateRecord = await consumeOAuthState(db, {
      stateToken: stateParam,
      provider: "FACEBOOK",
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

  if (!stateRecord.codeVerifier) {
    return clearNonce(NextResponse.redirect(new URL("/accounts?error=invalid_state", origin)));
  }

  try {
    const { userAccessToken } = await exchangeFacebookCodeForLongLivedUserToken({
      code,
      codeVerifier: stateRecord.codeVerifier,
    });
    const [scopes, pages] = await Promise.all([
      fetchFacebookGrantedScopes(userAccessToken),
      fetchManageableFacebookPages(userAccessToken),
    ]);

    if (
      stateRecord.intent === "publish_upgrade" &&
      !scopes.includes(FACEBOOK_PUBLISH_REQUIRED_SCOPE)
    ) {
      return clearNonce(
        NextResponse.redirect(new URL("/accounts?error=facebook_publish_scope_denied", origin)),
      );
    }

    if (pages.length === 0) {
      return clearNonce(
        NextResponse.redirect(new URL("/accounts?error=no_facebook_pages", origin)),
      );
    }

    // Store discovered Pages + tokens encrypted server-side until the user explicitly selects one.
    const aad = `${stateRecord.organizationId}:${user.id}:fb_select`;
    const encryptedPages = encryptToken(
      JSON.stringify({ scopes, intent: stateRecord.intent, pages }),
      aad,
    );

    const { stateToken: selectionToken } = await createOAuthState(db, {
      provider: "FACEBOOK",
      organizationId: stateRecord.organizationId,
      userId: user.id,
      intent: "fb_select",
      returnTo: "/accounts",
      pendingPayloadEnc: encryptedPages.ciphertext,
      ttlMinutes: 10,
    });

    const response = clearNonce(
      NextResponse.redirect(new URL("/accounts?fb_select=1", origin)),
    );
    response.cookies.set(FB_SELECT_COOKIE, selectionToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 10,
    });
    return response;
  } catch (err) {
    console.error("Facebook OAuth callback failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return clearNonce(
      NextResponse.redirect(new URL("/accounts?error=facebook_exchange_failed", origin)),
    );
  }
}
