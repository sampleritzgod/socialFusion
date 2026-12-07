import { UserMenu } from "@/features/auth/user-menu";
import { WorkspaceSwitcher, type WorkspaceOption } from "@/features/workspace/workspace-switcher";
import { MobileNav } from "./mobile-nav";

export function Topbar({
  user,
  workspaces,
  activeWorkspaceId,
}: {
  user: { name: string | null; email: string };
  workspaces: WorkspaceOption[];
  activeWorkspaceId: string | null;
}) {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur sm:px-6">
      <MobileNav />
      <WorkspaceSwitcher workspaces={workspaces} activeId={activeWorkspaceId} />
      <div className="ml-auto flex items-center gap-2">
        <UserMenu name={user.name} email={user.email} />
      </div>
    </header>
  );
}
