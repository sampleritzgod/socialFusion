import { ThemeToggle } from "@/components/shared/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { UserMenu, type UserAuthMethods } from "@/features/auth/user-menu";
import { WorkspaceSwitcher, type WorkspaceOption } from "@/features/workspace/workspace-switcher";
import { MobileNav } from "./mobile-nav";
import type { ActiveWorkspaceSummary } from "./sidebar";

export function Topbar({
  user,
  workspaces,
  activeWorkspaceId,
  activeWorkspace,
  authMethods,
}: {
  user: { name: string | null; email: string };
  workspaces: WorkspaceOption[];
  activeWorkspaceId: string | null;
  activeWorkspace?: ActiveWorkspaceSummary | null;
  authMethods?: UserAuthMethods;
}) {
  const workspaceCountLabel = activeWorkspace
    ? activeWorkspace.count === 1
      ? "1 workspace"
      : `${activeWorkspace.count} workspaces`
    : null;

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b border-border bg-card/75 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
      <MobileNav />
      <div className="lg:hidden">
        <WorkspaceSwitcher workspaces={workspaces} activeId={activeWorkspaceId} variant="topbar" />
      </div>

      {activeWorkspace ? (
        <div className="hidden min-w-0 items-center gap-2.5 lg:flex">
          <span className="truncate text-sm font-semibold text-foreground">{activeWorkspace.name}</span>
          <Badge variant="default" className="capitalize">
            {activeWorkspace.role.toLowerCase()}
          </Badge>
          <span className="h-4 w-px bg-border" aria-hidden />
          <span className="shrink-0 text-xs text-muted-foreground">{workspaceCountLabel}</span>
          <span className="h-4 w-px bg-border" aria-hidden />
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
            <span className="relative flex size-2" aria-hidden>
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-success/50" />
              <span className="relative inline-flex size-2 rounded-full bg-success" />
            </span>
            Foundation
          </span>
        </div>
      ) : (
        <span className="hidden text-xs text-muted-foreground lg:inline">No workspace selected</span>
      )}

      <div className="ml-auto flex items-center gap-2.5">
        <ThemeToggle />
        <span className="hidden h-5 w-px bg-border sm:block" aria-hidden />
        <UserMenu name={user.name} email={user.email} authMethods={authMethods} />
      </div>
    </header>
  );
}
