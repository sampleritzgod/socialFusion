import { NextResponse, type NextRequest } from "next/server";
import { isInstagramIntegrationConfigured } from "@/config/env";
import { getOrgContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { buildInstagramAuthorizeUrl } from "@/services/integrations/instagram-oauth";
import { createOAuthState, OAUTH_NONCE_COOKIE } from "@/services/integrations/oauth-state";

export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const ctx = await getOrgContext();
  if (!ctx.active) {
    return NextResponse.redirect(new URL("/accounts?error=no_workspace", origin));
  }
  if (!can(ctx.active.role, "account:manage")) {
    return NextResponse.redirect(new URL("/accounts?error=forbidden", origin));
  }
  if (!isInstagramIntegrationConfigured()) {
    return NextResponse.redirect(new URL("/accounts?error=instagram_not_configured", origin));
  }

  const intentParam = request.nextUrl.searchParams.get("intent");
  const intent =
    intentParam === "publish_upgrade"
      ? "publish_upgrade"
      : intentParam === "reconnect"
        ? "reconnect"
        : "connect";

  const { stateToken } = await createOAuthState(getDb(), {
    provider: "INSTAGRAM",
    organizationId: ctx.active.organization.id,
    userId: ctx.user.id,
    intent,
    returnTo: "/accounts",
  });

  const authorizeUrl = buildInstagramAuthorizeUrl({
    state: stateToken,
    rerequest: intent !== "connect",
  });
  const response = NextResponse.redirect(authorizeUrl);
  response.cookies.set(`${OAUTH_NONCE_COOKIE}_ig`, stateToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/integrations/instagram/callback",
    maxAge: 60 * 10,
  });
  return response;
}
