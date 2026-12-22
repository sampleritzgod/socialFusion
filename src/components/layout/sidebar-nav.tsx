"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { mainNav, secondaryNav, type NavItem } from "@/config/navigation";
import { Badge } from "@/components/ui/badge";

function NavLink({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const pathname = usePathname();
  const Icon = item.icon;
  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);

  const base =
    "relative flex items-center gap-3 rounded-[10px] px-3 py-2 text-[13.5px] leading-5 transition-colors duration-150";

  if (!item.available) {
    return (
      <span
        aria-disabled="true"
        className={cn(base, "cursor-not-allowed font-medium text-muted-foreground/80 select-none")}
      >
        <Icon className="size-4 shrink-0 text-muted-foreground/65" aria-hidden />
        <span className="flex-1 truncate">{item.title}</span>
        <Badge variant="muted" className="rounded-md px-1.5 py-0.5 text-[10px] font-medium leading-none">
          Soon
        </Badge>
      </span>
    );
  }

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        base,
        active
          ? "bg-accent font-semibold text-accent-foreground ring-1 ring-inset ring-primary/20 dark:text-[#5EBE97] dark:ring-[#5EBE97]/25"
          : "font-medium text-muted-foreground hover:bg-secondary hover:text-foreground",
      )}
    >
      {active ? (
        <span
          aria-hidden
          className="absolute top-1/2 left-0 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-primary dark:bg-[#5EBE97] dark:shadow-[0_0_8px_rgba(94,190,151,0.65)]"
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
    <nav aria-label="Main" className="flex flex-1 flex-col gap-6 overflow-y-auto px-3 py-4">
      <div>
        <p className="px-3 pb-2 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
          Workspace
        </p>
        <ul className="flex flex-col gap-1">
          {mainNav.map((item) => (
            <li key={item.href}>
              <NavLink item={item} onNavigate={onNavigate} />
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-auto border-t border-border pt-4">
        <p className="px-3 pb-2 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
          Team &amp; Settings
        </p>
        <ul className="flex flex-col gap-1">
          {secondaryNav.map((item) => (
            <li key={item.href}>
              <NavLink item={item} onNavigate={onNavigate} />
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
