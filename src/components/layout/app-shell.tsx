import { connection } from "next/server";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { isGoogleAuthConfigured } from "@/config/env";
import { getOrgContext, requireUser } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { getUserAuthMethods } from "@/services/auth/google-account";

/** Authenticated shell. Reads the session, so it must render inside <Suspense>. */
export async function AppShell({ children }: { children: React.ReactNode }) {
  // Defer Auth.js session check (which can mint a CSRF token with crypto.getRandomValues())
  // to request time so it is never prerendered or shared across visitors.
  await connection();
  const user = await requireUser();
  const [{ memberships, active }, authMethods] = await Promise.all([
    getOrgContext(),
    getUserAuthMethods(getDb(), user.id),
  ]);

  const workspaces = memberships.map((m) => ({
    id: m.organization.id,
    name: m.organization.name,
    role: m.role,
  }));
  const activeWorkspace = active
    ? { name: active.organization.name, role: active.role, count: memberships.length }
    : null;

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-[10px] focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <Sidebar workspaces={workspaces} activeWorkspaceId={active?.organization.id ?? null} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          user={{ name: user.name, email: user.email }}
          workspaces={workspaces}
          activeWorkspaceId={active?.organization.id ?? null}
          activeWorkspace={activeWorkspace}
          authMethods={{ ...authMethods, googleConfigured: isGoogleAuthConfigured() }}
        />
        <main id="main" className="sf-ambient-canvas flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1360px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
