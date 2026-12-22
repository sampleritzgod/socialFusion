import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getCurrentUser } from "@/lib/dal";

/**
 * Renders nothing; sends already-signed-in visitors to the dashboard. Place inside <Suspense>.
 *
 * `auth()` runs Auth.js's session action, which mints a fresh per-visitor CSRF token with
 * `crypto.getRandomValues()` whenever the request has no valid CSRF cookie. That value is
 * security-sensitive and must never be prerendered or shared between visitors, so the
 * session check is deferred to request time. Only this guard is excluded from the static
 * shell; the surrounding page content still prerenders.
 */
export async function RedirectIfAuthenticated() {
  await connection();
  const user = await getCurrentUser();
  if (user) redirect("/dashboard");
  return null;
}
