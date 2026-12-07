import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/dal";

/** Renders nothing; sends already-signed-in visitors to the dashboard. Place inside <Suspense>. */
export async function RedirectIfAuthenticated() {
  const user = await getCurrentUser();
  if (user) redirect("/dashboard");
  return null;
}
