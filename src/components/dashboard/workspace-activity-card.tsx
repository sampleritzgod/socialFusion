import { connection } from "next/server";
import { Activity } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getOrgContext } from "@/lib/dal";

/** Reads verified workspace summary from the cached request context; render inside <Suspense>. */
export async function WorkspaceActivityCard() {
  await connection();
  const { active, memberships } = await getOrgContext();

  return (
    <Card className="sf-enter sf-delay-5">
      <CardHeader className="flex-row items-start justify-between gap-3 border-b border-border pb-4">
        <div className="space-y-1">
          <CardTitle className="text-[17px] tracking-[-0.015em]">Workspace &amp; activity</CardTitle>
          <CardDescription>Verified workspace summary and future audit trail.</CardDescription>
        </div>
        <Badge variant="muted" className="shrink-0">
          Empty
        </Badge>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-border bg-secondary/40 px-3 py-2.5">
            <dt className="text-[11px] font-medium text-muted-foreground">Active role</dt>
            <dd className="mt-1 text-sm font-semibold text-foreground capitalize">
              {active ? active.role.toLowerCase() : "None"}
            </dd>
          </div>
          <div className="rounded-xl border border-border bg-secondary/40 px-3 py-2.5">
            <dt className="text-[11px] font-medium text-muted-foreground">Workspaces</dt>
            <dd className="mt-1 text-sm font-semibold text-foreground tabular-nums">
              {memberships.length}
            </dd>
          </div>
        </dl>

        <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-secondary/30 px-4 py-5 text-center">
          <span className="flex size-9 items-center justify-center rounded-lg bg-card text-muted-foreground ring-1 ring-border">
            <Activity className="size-4" aria-hidden />
          </span>
          <p className="text-[13px] font-semibold text-foreground">No content activity yet</p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Draft edits, approval decisions, and publish attempts will appear here once content workflows are
            enabled.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
