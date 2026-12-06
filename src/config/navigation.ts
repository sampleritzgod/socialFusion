import {
  BarChart3,
  CalendarDays,
  FileText,
  Image as ImageIcon,
  LayoutDashboard,
  Link2,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  title: string;
  href: string;
  icon: LucideIcon;
  /** Pages that do not exist yet are shown disabled rather than linking to a 404. */
  available: boolean;
};

export const mainNav: NavItem[] = [
  { title: "Dashboard", href: "/dashboard", icon: LayoutDashboard, available: true },
  { title: "Calendar", href: "/calendar", icon: CalendarDays, available: false },
  { title: "Posts", href: "/posts", icon: FileText, available: false },
  { title: "Media library", href: "/media", icon: ImageIcon, available: false },
  { title: "Social accounts", href: "/accounts", icon: Link2, available: false },
  { title: "Analytics", href: "/analytics", icon: BarChart3, available: false },
];

export const secondaryNav: NavItem[] = [
  { title: "Team", href: "/team", icon: Users, available: false },
  { title: "Settings", href: "/settings", icon: Settings, available: false },
];
