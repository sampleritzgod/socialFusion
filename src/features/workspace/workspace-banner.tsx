import { connection } from "next/server";
import { Building2 } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Badge } from "@/components/ui/badge";
import { getOrgContext } from "@/lib/dal";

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
        description="Use the workspace menu in the top bar to create one."
        className="mb-6"
      />
    );
  }

  return (
    <p className="mb-6 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      Signed in as {user.name ?? user.email} in
      <span className="font-medium text-foreground">{active.organization.name}</span>
      <Badge variant="secondary" className="capitalize">
        {active.role.toLowerCase()}
      </Badge>
    </p>
  );
}
