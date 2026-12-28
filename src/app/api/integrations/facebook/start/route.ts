import { NextResponse, type NextRequest } from "next/server";
import { isFacebookIntegrationConfigured } from "@/config/env";
import { getOrgContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { buildFacebookAuthorizeUrl } from "@/services/integrations/facebook-oauth";
import {
  createOAuthState,
  generatePkcePair,
  OAUTH_NONCE_COOKIE,
} from "@/services/integrations/oauth-state";

export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const ctx = await getOrgContext();
  if (!ctx.active) {
    return NextResponse.redirect(new URL("/accounts?error=no_workspace", origin));
  }
  if (!can(ctx.active.role, "account:manage")) {
    return NextResponse.redirect(new URL("/accounts?error=forbidden", origin));
  }
  if (!isFacebookIntegrationConfigured()) {
    return NextResponse.redirect(new URL("/accounts?error=facebook_not_configured", origin));
  }

  const intentParam = request.nextUrl.searchParams.get("intent");
  const intent =
    intentParam === "publish_upgrade"
      ? "publish_upgrade"
      : intentParam === "reconnect"
        ? "reconnect"
        : "connect";
  const { codeVerifier, codeChallenge } = generatePkcePair();

  const { stateToken } = await createOAuthState(getDb(), {
    provider: "FACEBOOK",
    organizationId: ctx.active.organization.id,
    userId: ctx.user.id,
    intent,
    codeVerifier,
    returnTo: "/accounts",
  });

  const authorizeUrl = buildFacebookAuthorizeUrl({
    state: stateToken,
    codeChallenge,
    rerequest: intent === "reconnect" || intent === "publish_upgrade",
    includePublishScope: intent === "publish_upgrade",
  });
  const response = NextResponse.redirect(authorizeUrl);
  response.cookies.set(`${OAUTH_NONCE_COOKIE}_fb`, stateToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/integrations/facebook/callback",
    maxAge: 60 * 10,
  });
  return response;
}
