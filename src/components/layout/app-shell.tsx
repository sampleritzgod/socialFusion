import { connection } from "next/server";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { getOrgContext } from "@/lib/dal";

/** Authenticated shell. Reads the session, so it must render inside <Suspense>. */
export async function AppShell({ children }: { children: React.ReactNode }) {
  // Defer Auth.js session check (which can mint a CSRF token with crypto.getRandomValues())
  // to request time so it is never prerendered or shared across visitors.
  await connection();
  const { user, memberships, active } = await getOrgContext();

  return (
    <div className="flex h-dvh overflow-hidden">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          user={{ name: user.name, email: user.email }}
          workspaces={memberships.map((m) => ({ id: m.organization.id, name: m.organization.name, role: m.role }))}
          activeWorkspaceId={active?.organization.id ?? null}
        />
        <main id="main" className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-6xl p-4 sm:p-6 lg:p-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
