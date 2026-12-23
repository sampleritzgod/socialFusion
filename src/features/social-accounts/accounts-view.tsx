import { connection } from "next/server";
import { Building2, FlaskConical, Link2, Shield, ShieldAlert } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { isDemoModeAllowed } from "@/config/env";
import { getOrgContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { listSocialAccounts } from "@/services/social-accounts/social-account-service";
import { AccountCard, type SocialAccountCardData } from "./account-card";
import { AddDemoAccountDialog } from "./add-demo-account-dialog";

function formatShortDate(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/** Reads the authenticated session and workspace-scoped accounts; render inside <Suspense>. */
export async function AccountsView() {
  await connection();
  const { active, user } = await getOrgContext();

  if (!active) {
    return (
      <>
        <PageHeader
          title="Social Accounts"
          description="Manage simulated Demo Mode channels scoped to your active workspace."
        />
        <EmptyState
          icon={Building2}
          title="No active workspace"
          description="Create or select a workspace from the sidebar menu to manage social accounts."
        />
      </>
    );
  }

  const demoModeAllowed = isDemoModeAllowed();
  const ctx = {
    userId: user.id,
    organizationId: active.organization.id,
    role: active.role,
  };
  const accounts = await listSocialAccounts(getDb(), ctx);
  const canManage = can(active.role, "account:manage");

  const activeCount = accounts.filter((a) => a.status === "ACTIVE").length;
  const disabledCount = accounts.filter((a) => a.status !== "ACTIVE").length;
  const demoCount = accounts.filter((a) => a.mode === "DEMO").length;
  const liveCount = accounts.filter((a) => a.mode === "LIVE").length;

  const cards: SocialAccountCardData[] = accounts.map((account) => ({
    id: account.id,
    platform: account.platform,
    mode: account.mode,
    displayName: account.displayName,
    handle: account.handle,
    status: account.status,
    createdAtLabel: formatShortDate(account.createdAt),
    addedByLabel: account.connectedBy?.name ?? account.connectedBy?.email ?? "Workspace member",
    referenceCount: account._count.targets + account._count.analytics,
  }));

  return (
    <>
      <div className="sf-enter">
        <PageHeader
          title="Social Accounts"
          description="Manage simulated Demo Mode channels scoped to your active workspace."
          actions={
            canManage ? (
              <AddDemoAccountDialog
                disabled={!demoModeAllowed}
                disabledReason="Demo Mode is disabled on this server (DEMO_MODE_ALLOWED is not enabled)."
              />
            ) : (
              <Badge variant="muted" className="gap-1.5 py-1 text-xs capitalize">
                <Shield className="size-3.5" aria-hidden />
                Read-only ({active.role.toLowerCase()})
              </Badge>
            )
          }
        />
      </div>

      {/* Honest Demo Mode disclosure */}
      <div
        className={
          demoModeAllowed
            ? "sf-enter sf-delay-1 sf-card-surface mb-6 flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-warning/25 bg-warning/[0.08] px-4 py-3.5"
            : "sf-enter sf-delay-1 sf-card-surface mb-6 flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-destructive/25 bg-destructive/[0.07] px-4 py-3.5"
        }
      >
        <div className="flex min-w-0 flex-1 items-start gap-2.5 text-[13px] leading-relaxed text-foreground">
          {demoModeAllowed ? (
            <FlaskConical className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          ) : (
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
          )}
          <div className="space-y-0.5">
            <p className="font-semibold">
              {demoModeAllowed
                ? "Demo Mode active — simulated accounts only"
                : "Demo Mode disabled in this environment"}
            </p>
            <p className="text-xs text-muted-foreground">
              {demoModeAllowed
                ? "No real OAuth connections, passwords, or access tokens are collected. Demo accounts are clearly marked and never publish to live social platforms."
                : "Adding new demo accounts is disabled because DEMO_MODE_ALLOWED is not enabled on the server. Existing records remain visible."}
            </p>
          </div>
        </div>
        <Badge variant={demoModeAllowed ? "warning" : "destructive"} className="shrink-0">
          {demoModeAllowed ? "Demo Mode enabled" : "Demo Mode off"}
        </Badge>
      </div>

      {/* Persisted workspace summary counts */}
      <section aria-label="Account summary" className="sf-enter sf-delay-2 mb-6 grid gap-4 sm:grid-cols-3">
        <div className="sf-card-surface rounded-2xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Demo accounts</p>
          <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground tabular-nums">
            {demoCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {liveCount} live OAuth connected
          </p>
        </div>

        <div className="sf-card-surface rounded-2xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Active</p>
          <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground tabular-nums">
            {activeCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Available for planned workflows</p>
        </div>

        <div className="sf-card-surface rounded-2xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Disabled</p>
          <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground tabular-nums">
            {disabledCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Deactivated without deleting history</p>
        </div>
      </section>

      {cards.length === 0 ? (
        <div className="sf-enter sf-delay-3">
          <EmptyState
            icon={Link2}
            title="No social accounts in this workspace"
            description={
              canManage
                ? "Add a simulated Demo Mode account for Instagram, Facebook Pages, LinkedIn, YouTube, or X to prepare your workspace."
                : "No simulated demo accounts have been added yet. Ask a workspace Owner or Admin to add one."
            }
            action={
              canManage ? (
                <AddDemoAccountDialog
                  disabled={!demoModeAllowed}
                  disabledReason="Demo Mode is disabled on this server."
                />
              ) : undefined
            }
          />
        </div>
      ) : (
        <section
          aria-label="Workspace social accounts"
          className="sf-enter sf-delay-3 grid gap-4 md:grid-cols-2 xl:grid-cols-3"
        >
          {cards.map((account) => (
            <AccountCard key={account.id} account={account} canManage={canManage} />
          ))}
        </section>
      )}
    </>
  );
}
