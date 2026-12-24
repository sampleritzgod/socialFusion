import { cookies } from "next/headers";
import { connection } from "next/server";
import { Building2, CheckCircle2, CircleAlert, Link2, Shield } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { FormAlert } from "@/components/shared/form-alert";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  isFacebookIntegrationConfigured,
  isInstagramIntegrationConfigured,
} from "@/config/env";
import { isTokenEncryptionConfigured } from "@/lib/crypto/token-encryption";
import { getOrgContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import type { DiscoveredFacebookPage } from "@/services/integrations/facebook-oauth";
import {
  FB_SELECT_COOKIE,
  readPendingOAuthSelection,
} from "@/services/integrations/oauth-state";
import {
  listConnectedSocialAccounts,
  summarizeConnectedSocialAccounts,
} from "@/services/social-accounts/social-account-service";
import { AccountCard, type SocialAccountCardData } from "./account-card";
import { FacebookPageSelectorDialog } from "./facebook-page-selector-dialog";
import { PlatformIcon } from "./platform-icon";

const ERROR_MESSAGES: Record<string, string> = {
  no_workspace: "Create or select a workspace before connecting a social account.",
  forbidden: "Only workspace Owners and Admins can connect or manage social accounts.",
  facebook_not_configured:
    "Facebook Page OAuth is not configured on this server. Set META_APP_ID, META_APP_SECRET, META_FACEBOOK_REDIRECT_URI, and TOKEN_ENCRYPTION_KEY.",
  instagram_not_configured:
    "Instagram OAuth is not configured on this server. Set META_INSTAGRAM_APP_ID, META_INSTAGRAM_APP_SECRET, META_INSTAGRAM_REDIRECT_URI, and TOKEN_ENCRYPTION_KEY.",
  oauth_denied: "Authorization was cancelled or denied at the provider.",
  invalid_state: "OAuth state validation failed. Please start the connection again.",
  expired_state: "The authorization session expired or was already used. Please try again.",
  no_facebook_pages:
    "No manageable Facebook Pages were returned. In Facebook's authorization dialog, click 'Edit previous settings' and select your Page (or choose 'Opt in to all current and future Pages'), then try again.",
  facebook_publish_scope_denied:
    "Facebook did not grant pages_manage_posts permission. Confirm pages_manage_posts is added under Use cases in your Meta App Dashboard and approve it during Facebook sign-in. Your existing connection was preserved.",
  facebook_exchange_failed:
    "We couldn't complete Facebook Page authentication with Meta. Verify app credentials, redirect URI, and app roles.",
  instagram_exchange_failed:
    "We couldn't complete Instagram authentication with Meta. Verify app credentials, redirect URI, and Instagram Professional account access.",
  instagram_personal_unsupported:
    "Personal Instagram accounts are not supported. Convert your account to a Business or Creator account and try again.",
  duplicate_account: "That social account is already connected to this workspace.",
};

const SUCCESS_MESSAGES: Record<string, string> = {
  facebook: "Facebook Page verified with Meta Graph API and connected to this workspace.",
  facebook_publish:
    "Facebook Page publishing permission (pages_manage_posts & CREATE_CONTENT) verified and enabled.",
  instagram: "Instagram Professional account verified with Meta and connected to this workspace.",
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

/** Reads the authenticated session and workspace-scoped verified accounts; render inside <Suspense>. */
export async function AccountsView({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; connected?: string; fb_select?: string }>;
}) {
  await connection();
  const [{ active, user }, params] = await Promise.all([getOrgContext(), searchParams]);

  if (!active) {
    return (
      <>
        <PageHeader
          title="Social Accounts"
          description="Connect real Facebook Pages and Instagram Professional accounts to your workspace."
        />
        <EmptyState
          icon={Building2}
          title="No active workspace"
          description="Create or select a workspace from the sidebar menu to connect social accounts."
        />
      </>
    );
  }

  const db = getDb();
  const ctx = {
    userId: user.id,
    organizationId: active.organization.id,
    role: active.role,
  };

  const encryptionConfigured = isTokenEncryptionConfigured();
  const facebookConfigured = isFacebookIntegrationConfigured();
  const instagramConfigured = isInstagramIntegrationConfigured();
  const canManage = can(active.role, "account:manage");

  const accounts = await listConnectedSocialAccounts(db, ctx);
  const counts = summarizeConnectedSocialAccounts(accounts);

  let pendingPages: { pageId: string; name: string; username: string | null; category: string | null }[] | null =
    null;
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

  const errorMessage =
    typeof params.error === "string"
      ? ERROR_MESSAGES[params.error] ?? "Social account connection failed. Please try again."
      : null;
  const successMessage =
    typeof params.connected === "string" ? SUCCESS_MESSAGES[params.connected] ?? null : null;

  const connectedFacebookAccounts = accounts.filter(
    (a) => a.platform === "FACEBOOK" && a.status === "ACTIVE" && Boolean(a.lastVerifiedAt),
  );
  const connectedFacebookCount = connectedFacebookAccounts.length;
  const connectedFacebookPageIds = connectedFacebookAccounts.map((a) => a.platformAccountId);
  const connectedInstagramCount = accounts.filter(
    (a) => a.platform === "INSTAGRAM" && a.status === "ACTIVE" && Boolean(a.lastVerifiedAt),
  ).length;

  const cards: SocialAccountCardData[] = accounts.map((account) => ({
    id: account.id,
    platform: account.platform,
    platformAccountId: account.platformAccountId,
    displayName: account.displayName,
    handle: account.handle,
    avatarUrl: account.avatarUrl,
    accountType: account.accountType,
    status: account.status,
    scopes: account.scopes,
    pageTasks: account.pageTasks,
    lastVerifiedAtLabel: formatDateTimeUtc(account.lastVerifiedAt),
    tokenExpiresAtLabel: formatShortDate(account.tokenExpiresAt),
    lastError: account.lastError,
    addedByLabel: account.connectedBy?.name ?? account.connectedBy?.email ?? "Workspace member",
  }));

  const anyMissingConfig = !encryptionConfigured || !facebookConfigured || !instagramConfigured;
  const partialReady = encryptionConfigured && (facebookConfigured || instagramConfigured) && anyMissingConfig;
  const calmFacebookConnectedBanner =
    encryptionConfigured && facebookConfigured && !instagramConfigured && connectedFacebookCount > 0;
  const calmInstagramConnectedBanner =
    encryptionConfigured && instagramConfigured && !facebookConfigured && connectedInstagramCount > 0;
  const missingDetails: string[] = [];
  if (!encryptionConfigured) {
    missingDetails.push(
      "TOKEN_ENCRYPTION_KEY is missing or invalid (32-byte base64 required for encrypted storage).",
    );
  } else {
    if (!facebookConfigured) {
      missingDetails.push(
        "Facebook Page OAuth is missing (META_APP_ID, META_APP_SECRET, META_FACEBOOK_REDIRECT_URI).",
      );
    }
    if (!instagramConfigured) {
      missingDetails.push(
        "Instagram Business Login is missing (META_INSTAGRAM_APP_ID, META_INSTAGRAM_APP_SECRET, META_INSTAGRAM_REDIRECT_URI).",
      );
    }
  }

  return (
    <>
      {pendingPages ? (
        <FacebookPageSelectorDialog
          pages={pendingPages}
          connectedPageIds={connectedFacebookPageIds}
        />
      ) : null}

      <div className="sf-enter">
        <PageHeader
          title="Social Accounts"
          description="Connect verified Facebook Pages and Instagram Professional accounts to your active workspace."
          actions={
            canManage ? (
              <div className="flex flex-wrap items-center gap-2">
                {facebookConfigured ? (
                  connectedFacebookCount > 0 ? (
                    <Button asChild variant="secondary">
                      <a href="/api/integrations/facebook/start?intent=reconnect">
                        <CheckCircle2 className="size-3.5 text-success" aria-hidden />
                        <PlatformIcon platform="FACEBOOK" className="size-4" />
                        Add / Change Facebook Page
                      </a>
                    </Button>
                  ) : (
                    <Button asChild>
                      <a href="/api/integrations/facebook/start">
                        <PlatformIcon platform="FACEBOOK" className="size-4" />
                        Connect Facebook Page
                      </a>
                    </Button>
                  )
                ) : (
                  <Button
                    disabled
                    title="Configure META_APP_ID, META_APP_SECRET, META_FACEBOOK_REDIRECT_URI, and TOKEN_ENCRYPTION_KEY on the server."
                  >
                    <PlatformIcon platform="FACEBOOK" className="size-4" />
                    Connect Facebook Page
                  </Button>
                )}

                {instagramConfigured ? (
                  connectedInstagramCount > 0 ? (
                    <Button asChild variant="secondary">
                      <a href="/api/integrations/instagram/start?intent=reconnect">
                        <CheckCircle2 className="size-3.5 text-success" aria-hidden />
                        <PlatformIcon platform="INSTAGRAM" className="size-4" />
                        Add / Change Instagram
                      </a>
                    </Button>
                  ) : (
                    <Button asChild variant="outline">
                      <a href="/api/integrations/instagram/start">
                        <PlatformIcon platform="INSTAGRAM" className="size-4" />
                        Connect Instagram
                      </a>
                    </Button>
                  )
                ) : (
                  <Button
                    variant="outline"
                    disabled
                    title="Configure META_INSTAGRAM_APP_ID, META_INSTAGRAM_APP_SECRET, META_INSTAGRAM_REDIRECT_URI, and TOKEN_ENCRYPTION_KEY on the server."
                  >
                    <PlatformIcon platform="INSTAGRAM" className="size-4" />
                    Connect Instagram
                  </Button>
                )}
              </div>
            ) : (
              <Badge variant="muted" className="gap-1.5 py-1 text-xs capitalize">
                <Shield className="size-3.5" aria-hidden />
                Read-only ({active.role.toLowerCase()})
              </Badge>
            )
          }
        />
      </div>

      {errorMessage ? (
        <div className="sf-enter sf-delay-1 mb-5">
          <FormAlert>{errorMessage}</FormAlert>
        </div>
      ) : null}

      {successMessage ? (
        <div
          role="status"
          className="sf-enter sf-delay-1 mb-5 flex items-start gap-2.5 rounded-xl border border-success/25 bg-success/10 px-4 py-3 text-sm text-success"
        >
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{successMessage}</p>
        </div>
      ) : null}

      {calmFacebookConnectedBanner ? (
        <div className="sf-enter sf-delay-1 sf-card-surface mb-6 flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-border bg-secondary/40 px-4 py-3.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5 text-[13px] leading-relaxed text-foreground">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
            <div className="space-y-0.5">
              <p className="font-semibold">Facebook Page connected — Instagram setup pending</p>
              <p className="text-xs text-muted-foreground">
                Your workspace has {connectedFacebookCount} verified Facebook{" "}
                {connectedFacebookCount === 1 ? "Page" : "Pages"} connected. Add{" "}
                <code className="font-mono">META_INSTAGRAM_APP_ID</code>,{" "}
                <code className="font-mono">META_INSTAGRAM_APP_SECRET</code>, and{" "}
                <code className="font-mono">META_INSTAGRAM_REDIRECT_URI</code> in{" "}
                <code className="font-mono">.env</code> and restart the server to connect Instagram
                Professional accounts.
              </p>
            </div>
          </div>
          <Badge variant="muted" className="shrink-0">
            Instagram pending
          </Badge>
        </div>
      ) : calmInstagramConnectedBanner ? (
        <div className="sf-enter sf-delay-1 sf-card-surface mb-6 flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-border bg-secondary/40 px-4 py-3.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5 text-[13px] leading-relaxed text-foreground">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
            <div className="space-y-0.5">
              <p className="font-semibold">Instagram connected — Facebook setup pending</p>
              <p className="text-xs text-muted-foreground">
                Your workspace has {connectedInstagramCount} verified Instagram Professional{" "}
                {connectedInstagramCount === 1 ? "account" : "accounts"} connected. Add{" "}
                <code className="font-mono">META_APP_ID</code>,{" "}
                <code className="font-mono">META_APP_SECRET</code>, and{" "}
                <code className="font-mono">META_FACEBOOK_REDIRECT_URI</code> in{" "}
                <code className="font-mono">.env</code> and restart the server to connect Facebook
                Pages.
              </p>
            </div>
          </div>
          <Badge variant="muted" className="shrink-0">
            Facebook pending
          </Badge>
        </div>
      ) : anyMissingConfig ? (
        <div className="sf-enter sf-delay-1 sf-card-surface mb-6 flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-warning/25 bg-warning/[0.08] px-4 py-3.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5 text-[13px] leading-relaxed text-foreground">
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
            <div className="space-y-0.5">
              <p className="font-semibold">
                {partialReady
                  ? facebookConfigured
                    ? "Facebook Page OAuth is ready — Instagram setup pending"
                    : "Instagram Business Login is ready — Facebook setup pending"
                  : "Meta OAuth configuration required"}
              </p>
              <p className="text-xs text-muted-foreground">
                {missingDetails.join(" ")}{" "}
                Configure missing values in <code className="font-mono">.env</code> and restart the server.
                {" "}Meta App Review is required for users outside approved app roles.
              </p>
            </div>
          </div>
          <Badge variant="warning" className="shrink-0">
            {partialReady ? "Partial setup" : "Setup needed"}
          </Badge>
        </div>
      ) : null}

      {/* Verified live account counts */}
      <section aria-label="Account summary" className="sf-enter sf-delay-2 mb-6 grid gap-4 sm:grid-cols-3">
        <div className="sf-card-surface rounded-2xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Connected accounts</p>
          <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground tabular-nums">
            {counts.connected}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Verified via official Meta API</p>
        </div>

        <div className="sf-card-surface rounded-2xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Needs reconnection</p>
          <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground tabular-nums">
            {counts.reauthRequired}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Expired or revoked OAuth tokens</p>
        </div>

        <div className="sf-card-surface rounded-2xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Disconnected</p>
          <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground tabular-nums">
            {counts.disconnected}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Credentials cleared, history preserved</p>
        </div>
      </section>

      {cards.length === 0 ? (
        <div className="sf-enter sf-delay-3">
          <EmptyState
            icon={Link2}
            title="No connected social accounts"
            description={
              canManage
                ? "Connect a verified Facebook Page or Instagram Professional account (Business or Creator) to prepare this workspace."
                : "No live social accounts have been connected yet. Ask a workspace Owner or Admin to connect one."
            }
          />
        </div>
      ) : (
        <section
          aria-label="Connected social accounts"
          className="sf-enter sf-delay-3 grid gap-4 md:grid-cols-2 xl:grid-cols-3"
        >
          {cards.map((account) => (
            <AccountCard
              key={account.id}
              account={account}
              canManage={canManage}
              providerConfigured={
                account.platform === "FACEBOOK"
                  ? facebookConfigured
                  : account.platform === "INSTAGRAM"
                    ? instagramConfigured
                    : false
              }
            />
          ))}
        </section>
      )}
    </>
  );
}
