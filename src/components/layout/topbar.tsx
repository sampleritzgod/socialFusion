import { ThemeToggle } from "@/components/shared/theme-toggle";
import { UserMenu, type UserAuthMethods } from "@/features/auth/user-menu";
import { MobileNav } from "./mobile-nav";

export function Topbar({
  user,
  businessName,
  authMethods,
}: {
  user: { name: string | null; email: string };
  businessName: string | null;
  authMethods?: UserAuthMethods;
}) {
  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b border-border bg-card/85 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
      <MobileNav />
      {businessName ? (
        <span className="truncate text-sm font-semibold text-foreground">{businessName}</span>
      ) : null}

      <div className="ml-auto flex items-center gap-2.5">
        <ThemeToggle />
        <span className="hidden h-5 w-px bg-border sm:block" aria-hidden />
        <UserMenu
          name={user.name}
          email={user.email}
          businessName={businessName}
          authMethods={authMethods}
        />
      </div>
    </header>
  );
}
