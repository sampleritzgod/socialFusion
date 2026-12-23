import { connection } from "next/server";
import { Building2, Shield, UserCheck } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Badge } from "@/components/ui/badge";
import { getOrgContext } from "@/lib/dal";

const roleScopeSummary: Record<string, string> = {
  OWNER: "Full workspace & approval access",
  ADMIN: "Management & approval access",
  EDITOR: "Content authoring access",
  VIEWER: "Read-only workspace access",
};

/** Reads the session; render inside <Suspense>. */
export async function WorkspaceBanner() {
  // Defer Auth.js session check to request time (see AppShell).
  await connection();
  const { active, user } = await getOrgContext();

  if (!active) {
    return (
      <EmptyState
        icon={Building2}
        title="You aren't in a workspace yet"
        description="Use the workspace menu to create your first workspace."
        className="mb-6"
      />
    );
  }

  const scopeLabel = roleScopeSummary[active.role] ?? "Workspace member access";

  return (
    <div className="sf-enter sf-delay-1 sf-card-surface mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2.5 text-[13px]">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-[10px] bg-accent text-accent-foreground dark:text-[#5EBE97]">
          <Building2 className="size-3.5" aria-hidden />
        </span>
        <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-foreground">
          <span className="truncate">{active.organization.name}</span>
        </span>
        <Badge variant="default" className="capitalize">
          {active.role.toLowerCase()}
        </Badge>
        <span className="hidden text-border sm:inline" aria-hidden>
          |
        </span>
        <span className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:inline-flex">
          <Shield className="size-3.5 text-primary dark:text-[#5EBE97]" aria-hidden />
          {scopeLabel}
        </span>
      </div>

      <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <UserCheck className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="truncate">
          Signed in as <span className="font-medium text-foreground">{user.name ?? user.email}</span>
        </span>
      </div>
    </div>
  );
}
