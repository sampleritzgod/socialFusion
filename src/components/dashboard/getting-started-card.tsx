import Link from "next/link";
import { connection } from "next/server";
import { CheckCircle2, CircleDashed, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getOrgContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { cn } from "@/lib/utils";
import { countConnectedSocialAccounts } from "@/services/social-accounts/social-account-service";

type StageItem = {
  title: string;
  description: string;
  status: "done" | "pending" | "planned";
  badgeLabel: string;
  href?: string;
};

/** Reads the verified session/workspace context; render inside <Suspense>. */
export async function GettingStartedCard() {
  // Defer Auth.js session check to request time (reuses cached request lookup).
  await connection();
  const { active } = await getOrgContext();

  const hasWorkspace = Boolean(active);
  const accountCounts = active
    ? await countConnectedSocialAccounts(getDb(), {
        organizationId: active.organization.id,
        role: active.role,
      })
    : { connected: 0, reauthRequired: 0, disconnected: 0 };

  const hasConnectedAccounts = accountCounts.connected > 0;
  const stages: StageItem[] = [
    {
      title: "Account & session security",
      description: "Email/password or Google sign-in with server-validated sessions.",
      status: "done",
      badgeLabel: "Ready",
    },
    {
      title: "Workspace & role isolation",
      description: hasWorkspace
        ? `Multi-tenant scope and ${active?.role.toLowerCase()} permissions enforced.`
        : "Create a workspace to activate tenant isolation.",
      status: hasWorkspace ? "done" : "pending",
      badgeLabel: hasWorkspace ? "Active" : "Pending",
    },
    {
      title: "Connect social accounts",
      description: hasConnectedAccounts
        ? `${accountCounts.connected} verified Facebook/Instagram account${accountCounts.connected === 1 ? "" : "s"} connected.`
        : "Connect verified Facebook Pages or Instagram Professional accounts via OAuth.",
      status: hasConnectedAccounts ? "done" : "pending",
      badgeLabel: hasConnectedAccounts ? "Connected" : "Available",
      href: "/accounts",
    },
    {
      title: "Compose & approve posts",
      description: "Multi-target drafts, per-platform checks, and team review.",
      status: "planned",
      badgeLabel: "Planned",
    },
    {
      title: "Schedule & publish",
      description: "Timezone-aware scheduling with official publishing scopes.",
      status: "planned",
      badgeLabel: "Planned",
    },
  ];

  const completedCount = stages.filter((s) => s.status === "done").length;
  const totalCount = stages.length;
  const progressPercent = Math.round((completedCount / totalCount) * 100);

  return (
    <Card className="sf-enter sf-delay-3">
      <CardHeader className="border-b border-border pb-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="text-[17px] tracking-[-0.015em]">Get started</CardTitle>
            <CardDescription>Foundation progress and upcoming publishing stages.</CardDescription>
          </div>
          <span className="shrink-0 text-xs font-semibold text-foreground tabular-nums">
            {completedCount}/{totalCount}
          </span>
        </div>

        <div className="mt-3 space-y-1.5">
          <div
            role="progressbar"
            aria-label="Setup stage progress"
            aria-valuenow={completedCount}
            aria-valuemin={0}
            aria-valuemax={totalCount}
            className="h-1.5 w-full overflow-hidden rounded-full bg-secondary"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300 dark:bg-[#5EBE97] dark:shadow-[0_0_10px_rgba(94,190,151,0.5)]"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <p className="text-[11px] text-muted-foreground">
            {completedCount} of {totalCount} stages ready
          </p>
        </div>
      </CardHeader>

      <CardContent>
        <ol className="space-y-2.5">
          {stages.map((stage) => {
            const isDone = stage.status === "done";
            const isPending = stage.status === "pending";

            return (
              <li
                key={stage.title}
                className={cn(
                  "flex items-start gap-3 rounded-xl border px-3 py-2.5",
                  isDone
                    ? "border-success/20 bg-success/[0.05]"
                    : isPending
                      ? "border-warning/25 bg-warning/[0.05]"
                      : "border-border bg-secondary/35",
                )}
              >
                <span className="mt-0.5 shrink-0" aria-hidden>
                  {isDone ? (
                    <CheckCircle2 className="size-4 text-success" />
                  ) : isPending ? (
                    <Clock className="size-4 text-warning" />
                  ) : (
                    <CircleDashed className="size-4 text-muted-foreground/75" />
                  )}
                </span>

                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    {stage.href ? (
                      <Link
                        href={stage.href}
                        className={cn(
                          "text-[13px] font-medium leading-snug hover:text-primary hover:underline dark:hover:text-[#5EBE97]",
                          isDone || isPending ? "text-foreground" : "text-foreground/85",
                        )}
                      >
                        {stage.title}
                      </Link>
                    ) : (
                      <p
                        className={cn(
                          "text-[13px] font-medium leading-snug",
                          isDone || isPending ? "text-foreground" : "text-foreground/85",
                        )}
                      >
                        {stage.title}
                      </p>
                    )}
                    <Badge
                      variant={isDone ? "success" : isPending ? "warning" : "muted"}
                      className="shrink-0 px-1.5 py-0 text-[10px]"
                    >
                      {stage.badgeLabel}
                    </Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">{stage.description}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}
