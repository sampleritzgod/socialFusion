"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { mainNav, type NavItem } from "@/config/navigation";

function NavLink({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const pathname = usePathname();
  const Icon = item.icon;
  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex items-center gap-3 rounded-[10px] px-3 py-2 text-[13.5px] leading-5 transition-colors duration-150",
        active
          ? "bg-accent font-semibold text-accent-foreground ring-1 ring-inset ring-primary/20 dark:text-[#5EBE97] dark:ring-[#5EBE97]/25"
          : "font-medium text-muted-foreground hover:bg-secondary hover:text-foreground",
      )}
    >
      {active ? (
        <span
          aria-hidden
          className="absolute top-1/2 left-0 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-primary dark:bg-[#5EBE97]"
        />
      ) : null}
      <Icon
        className={cn(
          "size-4 shrink-0 transition-colors",
          active ? "text-primary dark:text-[#5EBE97]" : "text-muted-foreground",
        )}
        aria-hidden
      />
      <span className="truncate">{item.title}</span>
    </Link>
  );
}

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="flex flex-1 flex-col overflow-y-auto px-3 py-4">
      <ul className="flex flex-col gap-1">
        {mainNav.map((item) => (
          <li key={item.href}>
            <NavLink item={item} onNavigate={onNavigate} />
          </li>
        ))}
      </ul>
    </nav>
  );
}
