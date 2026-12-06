import { Logo } from "./logo";
import { SidebarNav } from "./sidebar-nav";

/** Fixed sidebar for large screens. Mobile uses MobileNav in the top bar. */
export function Sidebar() {
  return (
    <aside className="hidden w-64 shrink-0 flex-col border-r bg-sidebar lg:flex">
      <div className="flex h-14 items-center border-b px-5">
        <Logo />
      </div>
      <SidebarNav />
    </aside>
  );
}
