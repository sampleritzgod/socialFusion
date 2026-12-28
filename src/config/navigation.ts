import {
  CalendarDays,
  FileText,
  LayoutDashboard,
  Link2,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  title: string;
  href: string;
  icon: LucideIcon;
};

export const mainNav: NavItem[] = [
  { title: "Overview", href: "/dashboard", icon: LayoutDashboard },
  { title: "Publish", href: "/posts", icon: FileText },
  { title: "Calendar", href: "/calendar", icon: CalendarDays },
  { title: "Channels", href: "/accounts", icon: Link2 },
];
