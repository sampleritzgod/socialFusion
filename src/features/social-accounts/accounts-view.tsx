import { cookies } from "next/headers";
import { connection } from "next/server";
import { CheckCircle2, CircleAlert, Link2, Shield } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { FormAlert } from "@/components/shared/form-alert";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { BusinessSetupCard } from "@/features/workspace/business-setup-card";
import { getOrgContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import type { DiscoveredFacebookPage } from "@/services/integrations/facebook-oauth";
import type { DiscoveredInstagramAccount } from "@/services/integrations/instagram-oauth";
import {
  FB_SELECT_COOKIE,
  IG_SELECT_COOKIE,
  readPendingOAuthSelection,
} from "@/services/integrations/oauth-state";
import {
  getPlatformIntegration,
  listPlatformAvailabilitySnapshots,
} from "@/services/platforms/registry";
import { listConnectedSocialAccounts } from "@/services/social-accounts/social-account-service";
import { AccountCard, type SocialAccountCardData } from "./account-card";
import { ConnectChannelMenu, type ConnectablePlatformOption } from "./connect-channel-menu";
import { FacebookPageSelectorDialog } from "./facebook-page-selector-dialog";
import {
  InstagramAccountSelectorDialog,
  type SelectableInstagramAccount,
} from "./instagram-account-selector-dialog";
import { PlatformIcon } from "./platform-icon";

const ERROR_MESSAGES: Record<string, string> = {
  no_workspace: "Set up your business before connecting a channel.",
  forbidden: "Only business Owners and Admins can connect or manage channels.",
  facebook_not_configured: "Facebook Page OAuth is not configured on this server yet.",
  instagram_not_configured: "Instagram OAuth is not configured on this server yet.",
  oauth_denied: "Authorization was cancelled or denied at the provider.",
  invalid_state: "Authorization check failed. Please start the connection again.",
  expired_state: "The authorization session expired or was already used. Please try again.",
  no_facebook_pages:
    "No manageable Facebook Pages were returned. In Facebook's authorization dialog, select your Page and try again.",
  no_instagram_accounts:
    "No assigned Instagram Professional accounts were returned. In Meta's authorization dialog, select your Business Portfolio and Instagram account and try again.",
  facebook_publish_scope_denied:
    "Facebook did not grant posting permission (pages_manage_posts). Your existing connection was preserved.",
  instagram_publish_scope_denied:
    "Instagram did not grant publishing permission (instagram_content_publish). Your existing connection was preserved.",
  facebook_exchange_failed:
    "We couldn't complete Facebook Page authentication with Meta. Please try again.",
  instagram_exchange_failed:
    "We couldn't complete Instagram authentication with Meta. Please try again.",
  instagram_personal_unsupported:
    "Personal Instagram accounts are not supported. Convert your account to a Business or Creator account and try again.",
  duplicate_account: "That social account is already connected to this business.",
};

const SUCCESS_MESSAGES: Record<string, string> = {
  facebook: "Facebook Page verified and connected to your business.",
  facebook_publish: "Facebook Page publishing permission verified and enabled.",
  instagram: "Instagram Professional account verified and connected to your business.",
  instagram_publish: "Instagram publishing permission verified and enabled.",
};

function formatShortDate(date: Date | null): string | null {
  if (!date) return null;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatDateTimeUtc(date: Date | null): string | null {
  if (!date) return null;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(date);
}

type PendingFacebookPayload = {
  scopes: string[];
  intent: "connect" | "reconnect" | "publish_upgrade";
  pages: DiscoveredFacebookPage[];
};

type PendingInstagramPayload = {
  scopes: string[];
  intent: "connect" | "reconnect" | "publish_upgrade";
  accounts: DiscoveredInstagramAccount[];
};

/** Reads the authenticated session and business-scoped channels; render inside <Suspense>. */
export async function AccountsView({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    connected?: string;
    fb_select?: string;
    ig_select?: string;
  }>;
}) {
  await connection();
  const [{ active, user }, params] = await Promise.all([getOrgContext(), searchParams]);

  if (!active) {
    return (
      <>
        <PageHeader
          title="Channels"
          description="Connect and manage your business's social channels."
        />
        <BusinessSetupCard />
      </>
    );
  }

  const db = getDb();
  const ctx = {
    userId: user.id,
    organizationId: active.organization.id,
    role: active.role,
  };

  const canManage = can(active.role, "account:manage");
  const platformSnapshots = listPlatformAvailabilitySnapshots();
  const snapshotMap = new Map(platformSnapshots.map((s) => [s.platform, s]));

  const accounts = await listConnectedSocialAccounts(db, ctx);

  let pendingPages:
    | { pageId: string; name: string; username: string | null; category: string | null }[]
    | null = null;
  if (canManage && params.fb_select === "1") {
    const selectionToken = (await cookies()).get(FB_SELECT_COOKIE)?.value;
    const pending = await readPendingOAuthSelection<PendingFacebookPayload>(db, {
      selectionToken,
      provider: "FACEBOOK",
      userId: user.id,
      organizationId: active.organization.id,
      aad: `${active.organization.id}:${user.id}:fb_select`,
    });
    if (pending?.data?.pages?.length) {
      // Strip access tokens before passing page list to Client Component.
      pendingPages = pending.data.pages.map((p) => ({
        pageId: p.pageId,
        name: p.name,
        username: p.username,
        category: p.category,
      }));
    }
  }

  let pendingInstagramAccounts: SelectableInstagramAccount[] | null = null;
  if (canManage && params.ig_select === "1") {
    const selectionToken = (await cookies()).get(IG_SELECT_COOKIE)?.value;
    const pending = await readPendingOAuthSelection<PendingInstagramPayload>(db, {
      selectionToken,
      provider: "INSTAGRAM",
      expectedIntent: "ig_select",
      userId: user.id,
      organizationId: active.organization.id,
      aad: `${active.organization.id}:${user.id}:ig_select`,
    });
    if (pending?.data?.accounts?.length) {
      // Strip access tokens before passing Instagram account list to Client Component.
      pendingInstagramAccounts = pending.data.accounts.map((a) => ({
        platformAccountId: a.platformAccountId,
        displayName: a.displayName,
        username: a.username,
        accountType: a.accountType,
      }));
    }
  }

  const errorMessage =
    typeof params.error === "string"
      ? ERROR_MESSAGES[params.error] ?? "Channel connection failed. Please try again."
      : null;
  const successMessage =
    typeof params.connected === "string" ? SUCCESS_MESSAGES[params.connected] ?? null : null;

  const connectedFacebookPageIds = accounts
    .filter((a) => a.platform === "FACEBOOK" && a.status === "ACTIVE" && Boolean(a.lastVerifiedAt))
    .map((a) => a.platformAccountId);

  const connectedInstagramAccountIds = accounts
    .filter((a) => a.platform === "INSTAGRAM" && a.status === "ACTIVE" && Boolean(a.lastVerifiedAt))
    .map((a) => a.platformAccountId);

  const connectablePlatforms: ConnectablePlatformOption[] = platformSnapshots
    .filter((snapshot) => snapshot.availability === "supported_available" && snapshot.connectPath)
    .map((snapshot) => {
      const hasConnected = accounts.some(
        (a) =>
          a.platform === snapshot.platform &&
          a.status === "ACTIVE" &&
          Boolean(a.lastVerifiedAt),
      );
      return {
        platform: snapshot.platform,
        label: snapshot.label,
        connectHref:
          hasConnected && snapshot.reconnectPath ? snapshot.reconnectPath : snapshot.connectPath!,
        isConnected: hasConnected,
      };
    });

  const cards: SocialAccountCardData[] = accounts.map((account) => {
    const integration = getPlatformIntegration(account.platform);
    const snapshot = snapshotMap.get(account.platform);
    const isConfigured = snapshot?.isConfigured ?? false;
    const authEval = integration.evaluatePublishAuth({
      status: account.status,
      lastVerifiedAt: account.lastVerifiedAt,
      scopes: account.scopes,
      pageTasks: account.pageTasks,
      accountType: account.accountType,
      tokenExpiresAt: account.tokenExpiresAt,
    });

    return {
      id: account.id,
      platform: account.platform,
      displayName: account.displayName,
      handle: account.handle,
      accountType: account.accountType,
      avatarUrl: account.avatarUrl,
      status: account.status,
      lastVerifiedAtLabel: formatDateTimeUtc(account.lastVerifiedAt),
      tokenExpiresAtLabel: formatShortDate(account.tokenExpiresAt),
      lastError: account.lastError,
      canVerify: integration.capabilities.verifyImplemented && isConfigured,
      reconnectHref: isConfigured ? integration.connection.reconnectPath : null,
      publishCapabilityState: authEval.state,
      publishCapabilityLabel: authEval.label,
      publishUpgradeHref: isConfigured && authEval.canUpgrade ? authEval.upgradePath : null,
    };
  });

  const noImplementedConfigured = !platformSnapshots.some(
    (snapshot) => snapshot.availability === "supported_available",
  );

  return (
    <>
      {pendingPages ? (
        <FacebookPageSelectorDialog
          pages={pendingPages}
          connectedPageIds={connectedFacebookPageIds}
        />
      ) : null}

      {pendingInstagramAccounts ? (
        <InstagramAccountSelectorDialog
          accounts={pendingInstagramAccounts}
          connectedAccountIds={connectedInstagramAccountIds}
        />
      ) : null}

      <PageHeader
        title="Channels"
        description="See which platforms are available, check connection health, and manage accounts."
        actions={
          canManage ? (
            <ConnectChannelMenu availablePlatforms={connectablePlatforms} />
          ) : (
            <Badge variant="muted" className="gap-1.5 py-1 text-xs capitalize">
              <Shield className="size-3.5" aria-hidden />
              Read-only ({active.role.toLowerCase()})
            </Badge>
          )
        }
      />

      {errorMessage ? (
        <div className="mb-5">
          <FormAlert>{errorMessage}</FormAlert>
        </div>
      ) : null}

      {successMessage ? (
        <div
          role="status"
          className="mb-5 flex items-start gap-2.5 rounded-xl border border-success/25 bg-success/10 px-4 py-3 text-sm text-success"
        >
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{successMessage}</p>
        </div>
      ) : null}

      {noImplementedConfigured ? (
        <div
          role="status"
          className="mb-6 flex items-start gap-2.5 rounded-2xl border border-warning/25 bg-warning/[0.08] px-4 py-3.5 text-sm text-foreground"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <p>Social channel OAuth is not configured on this server yet.</p>
        </div>
      ) : null}

      {/* Platform capability overview (derived from platform registry) */}
      <section aria-label="Supported platforms" className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {platformSnapshots.map((snapshot) => {
          const connectedAccounts = accounts.filter(
            (a) =>
              a.platform === snapshot.platform &&
              a.status === "ACTIVE" &&
              Boolean(a.lastVerifiedAt),
          );
          const needsAttention = accounts.some(
            (a) => a.platform === snapshot.platform && a.status === "REAUTH_REQUIRED",
          );
          const readyToPublish = connectedAccounts.some(
            (a) =>
              getPlatformIntegration(a.platform).evaluatePublishAuth({
                status: a.status,
                lastVerifiedAt: a.lastVerifiedAt,
                scopes: a.scopes,
                pageTasks: a.pageTasks,
                accountType: a.accountType,
                tokenExpiresAt: a.tokenExpiresAt,
              }).state === "ready_for_publishing",
          );

          let badgeLabel = "Planned";
          let badgeVariant: "success" | "warning" | "outline" | "muted" = "muted";

          if (needsAttention) {
            badgeLabel = "Needs attention";
            badgeVariant = "warning";
          } else if (connectedAccounts.length > 0) {
            badgeLabel = readyToPublish
              ? `Ready (${connectedAccounts.length})`
              : `Connected (${connectedAccounts.length})`;
            badgeVariant = readyToPublish ? "success" : "warning";
          } else if (snapshot.availability === "supported_available") {
            badgeLabel = "Available";
            badgeVariant = "outline";
          } else if (snapshot.connectImplemented && !snapshot.isConfigured) {
            badgeLabel = "Unavailable";
            badgeVariant = "muted";
          }

          return (
            <div
              key={snapshot.platform}
              className="sf-card-surface flex items-start justify-between gap-3 rounded-2xl border border-border bg-card p-4"
            >
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground ring-1 ring-inset ring-primary/15 dark:text-[#5EBE97] dark:ring-[#5EBE97]/25">
                  <PlatformIcon platform={snapshot.platform} className="size-5" />
                </span>
                <div className="min-w-0 space-y-1">
                  <h2 className="text-sm font-semibold text-foreground">{snapshot.label}</h2>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {snapshot.connectImplemented && !snapshot.isConfigured
                      ? "Not configured on this server yet."
                      : snapshot.capabilitySummary}
                  </p>
                </div>
              </div>
              <Badge variant={badgeVariant} className="shrink-0">
                {badgeLabel}
              </Badge>
            </div>
          );
        })}
      </section>

      {cards.length === 0 ? (
        <EmptyState
          icon={Link2}
          title="No connected accounts yet"
          description={
            canManage
              ? "Connect an available social channel using the button above."
              : "No social accounts have been connected yet. Ask a business Owner or Admin to connect one."
          }
        />
      ) : (
        <section
          aria-label="Connected accounts"
          className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"
        >
          {cards.map((account) => (
            <AccountCard
              key={account.id}
              account={account}
              canManage={canManage}
            />
          ))}
        </section>
      )}
    </>
  );
}
