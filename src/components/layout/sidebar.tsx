import { Logo } from "./logo";
import { SidebarNav } from "./sidebar-nav";

/** Fixed sidebar for large screens. Mobile uses MobileNav in the top bar. */
export function Sidebar() {
  return (
    <aside className="hidden w-[240px] shrink-0 flex-col border-r border-border bg-sidebar lg:flex">
      <div className="flex h-16 shrink-0 items-center border-b border-border px-5">
        <Logo />
      </div>
      <SidebarNav />
    </aside>
  );
}
