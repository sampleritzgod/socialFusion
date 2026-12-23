import { WorkspaceSwitcher, type WorkspaceOption } from "@/features/workspace/workspace-switcher";
import { Logo } from "./logo";
import { SidebarNav } from "./sidebar-nav";

export type ActiveWorkspaceSummary = {
  name: string;
  role: string;
  count: number;
};

export function SidebarFoundationFooter() {
  return (
    <div className="border-t border-border px-4 py-3">
      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-2 font-medium text-foreground/85">
          <span className="relative flex size-2" aria-hidden>
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-success/50" />
            <span className="relative inline-flex size-2 rounded-full bg-success" />
          </span>
          Stage C · Demo accounts
        </span>
        <span>No live OAuth</span>
      </div>
    </div>
  );
}

/** Fixed sidebar for large screens. Mobile uses MobileNav in the top bar. */
export function Sidebar({
  workspaces,
  activeWorkspaceId,
}: {
  workspaces: WorkspaceOption[];
  activeWorkspaceId: string | null;
}) {
  return (
    <aside className="hidden w-[260px] shrink-0 flex-col border-r border-border bg-sidebar lg:flex">
      <div className="flex h-16 shrink-0 items-center border-b border-border px-5">
        <Logo />
      </div>
      <div className="px-3 pt-4 pb-1">
        <WorkspaceSwitcher workspaces={workspaces} activeId={activeWorkspaceId} variant="sidebar" />
      </div>
      <SidebarNav />
      <SidebarFoundationFooter />
    </aside>
  );
}
