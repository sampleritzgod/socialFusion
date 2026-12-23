import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Optimistic redirect only: a missing session cookie sends visitors to /login
 * quickly. Real authentication and authorization happen in the Data Access
 * Layer (src/lib/dal.ts) — never rely on this file for security.
 */
const SESSION_COOKIES = [
  "authjs.session-token",
  "authjs.session-token.0",
  "__Secure-authjs.session-token",
  "__Secure-authjs.session-token.0",
];

export function proxy(request: NextRequest) {
  const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
  if (!hasSession) {
    const url = new URL("/login", request.url);
    return NextResponse.redirect(url);
  }
  const response = NextResponse.next();
  response.headers.set("Cache-Control", "private, no-store, no-cache, max-age=0, must-revalidate");
  return response;
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/accounts/:path*",
    "/media/:path*",
    "/posts/:path*",
    "/calendar/:path*",
  ],
};
