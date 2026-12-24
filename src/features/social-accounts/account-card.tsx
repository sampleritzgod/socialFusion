"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowLeftRight, CheckCircle2, RefreshCw, ShieldAlert, Unplug } from "lucide-react";
import { FormAlert } from "@/components/shared/form-alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  formatAccountHandle,
  PLATFORM_META,
  type SupportedPlatform,
} from "@/config/platforms";
import { cn } from "@/lib/utils";
import { disconnectSocialAccountAction, verifySocialAccountAction } from "./actions";
import { PlatformIcon } from "./platform-icon";

export type SocialAccountCardData = {
  id: string;
  platform: SupportedPlatform;
  platformAccountId: string;
  displayName: string;
  handle: string | null;
  avatarUrl: string | null;
  accountType: string | null;
  status: "ACTIVE" | "REAUTH_REQUIRED" | "REVOKED" | "DISABLED";
  scopes: string[];
  pageTasks: string[];
  lastVerifiedAtLabel: string | null;
  tokenExpiresAtLabel: string | null;
  lastError: string | null;
  addedByLabel: string;
};

function formatAccountType(platform: SupportedPlatform, accountType: string | null): string {
  if (platform === "FACEBOOK") return accountType && accountType !== "PAGE" ? `${accountType} Page` : "Facebook Page";
  if (platform === "INSTAGRAM") {
    if (accountType === "BUSINESS") return "Instagram Business";
    if (accountType === "CREATOR") return "Instagram Creator";
    return "Instagram Professional";
  }
  return accountType ?? PLATFORM_META[platform].label;
}

export function AccountCard({
  account,
  canManage,
  providerConfigured,
}: {
  account: SocialAccountCardData;
  canManage: boolean;
  providerConfigured: boolean;
}) {
  const router = useRouter();
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  const meta = PLATFORM_META[account.platform];
  const formattedHandle = formatAccountHandle(account.platform, account.handle);
  const isConnected = account.status === "ACTIVE" && Boolean(account.lastVerifiedAtLabel);
  const needsReauth = account.status === "REAUTH_REQUIRED";
  const isDisconnected = account.status === "REVOKED" || account.status === "DISABLED";
  const isFacebookPublishReady =
    account.platform === "FACEBOOK" &&
    account.scopes.includes("pages_manage_posts") &&
    account.pageTasks.includes("CREATE_CONTENT");
  const reconnectHref =
    account.platform === "FACEBOOK"
      ? "/api/integrations/facebook/start?intent=reconnect"
      : account.platform === "INSTAGRAM"
        ? "/api/integrations/instagram/start?intent=reconnect"
        : null;

  function handleVerify() {
    setActionError(null);
    setActionNotice(null);
    const fd = new FormData();
    fd.set("accountId", account.id);
    startTransition(async () => {
      const res = await verifySocialAccountAction(fd);
      if (res.ok) {
        setActionNotice("Verified with Meta just now.");
        router.refresh();
      } else if (res.message) {
        setActionError(res.message);
      }
    });
  }

  function handleDisconnect() {
    setActionError(null);
    setActionNotice(null);
    const fd = new FormData();
    fd.set("accountId", account.id);
    startTransition(async () => {
      const res = await disconnectSocialAccountAction(fd);
      if (res.ok) {
        setDisconnectOpen(false);
        router.refresh();
      } else if (res.message) {
        setActionError(res.message);
      }
    });
  }

  return (
    <>
      <Card
        className={cn(
          "h-full min-w-0 gap-4 p-5 hover:border-primary/25 dark:hover:border-[#5EBE97]/25",
          isDisconnected && "opacity-90",
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {account.avatarUrl && !avatarFailed ? (
              <span className="relative size-10 shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={account.avatarUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="size-10 rounded-xl object-cover ring-1 ring-border"
                />
                <span className="absolute -right-1 -bottom-1 flex size-4.5 items-center justify-center rounded-full border border-card bg-accent text-accent-foreground dark:text-[#5EBE97]">
                  <PlatformIcon platform={account.platform} className="size-2.5" />
                </span>
              </span>
            ) : (
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground ring-1 ring-inset ring-primary/15 dark:text-[#5EBE97] dark:ring-[#5EBE97]/25">
                <PlatformIcon platform={account.platform} className="size-5" />
              </span>
            )}
            <div className="min-w-0">
              <h3 className="truncate text-[15px] font-semibold tracking-[-0.01em] text-foreground">
                {account.displayName}
              </h3>
              <p className="truncate text-xs text-muted-foreground">
                {formattedHandle ? formattedHandle : meta.label}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline">{formatAccountType(account.platform, account.accountType)}</Badge>
          {isConnected ? (
            <Badge variant="success">Connected</Badge>
          ) : needsReauth ? (
            <Badge variant="warning" className="gap-1">
              <ShieldAlert className="size-3" aria-hidden />
              Reconnect required
            </Badge>
          ) : (
            <Badge variant="muted">Disconnected</Badge>
          )}
          {isConnected && account.platform === "FACEBOOK" ? (
            isFacebookPublishReady ? (
              <Badge variant="success">Publishing ready</Badge>
            ) : (
              <Badge variant="warning">Read-only</Badge>
            )
          ) : null}
        </div>

        {account.lastError ? (
          <p className="rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-xs leading-relaxed text-foreground">
            {account.lastError}
          </p>
        ) : null}

        <dl className="mt-auto grid min-w-0 gap-1.5 border-t border-border pt-3 text-xs text-muted-foreground">
          <div className="grid min-w-0 grid-cols-[max-content_minmax(0,1fr)] items-center gap-2">
            <dt className="shrink-0">Provider ID</dt>
            <dd className="min-w-0 truncate text-right font-mono text-[11px] text-foreground/85">
              {account.platformAccountId}
            </dd>
          </div>
          <div className="grid min-w-0 grid-cols-[max-content_minmax(0,1fr)] items-center gap-2">
            <dt className="shrink-0">Last verified</dt>
            <dd className="min-w-0 truncate text-right tabular-nums">
              {account.lastVerifiedAtLabel ?? "Not verified"}
            </dd>
          </div>
          <div className="grid min-w-0 grid-cols-[max-content_minmax(0,1fr)] items-center gap-2">
            <dt className="shrink-0">Token expiry</dt>
            <dd className="min-w-0 truncate text-right tabular-nums">
              {isDisconnected
                ? "Cleared"
                : account.tokenExpiresAtLabel ?? (account.platform === "FACEBOOK" ? "No fixed expiry" : "—")}
            </dd>
          </div>
          <div className="grid min-w-0 grid-cols-[max-content_minmax(0,1fr)] items-center gap-2">
            <dt className="shrink-0">Scopes</dt>
            <dd className="min-w-0 truncate text-right">
              {account.scopes.length > 0 ? account.scopes.join(", ") : "—"}
            </dd>
          </div>
          {account.platform === "FACEBOOK" && account.pageTasks.length > 0 ? (
            <div className="grid min-w-0 grid-cols-[max-content_minmax(0,1fr)] items-center gap-2">
              <dt className="shrink-0">Page tasks</dt>
              <dd className="min-w-0 truncate text-right font-mono text-[11px]">
                {account.pageTasks.join(", ")}
              </dd>
            </div>
          ) : null}
          <div className="grid min-w-0 grid-cols-[max-content_minmax(0,1fr)] items-center gap-2">
            <dt className="shrink-0">Connected by</dt>
            <dd className="min-w-0 truncate text-right">{account.addedByLabel}</dd>
          </div>
        </dl>

        {actionNotice ? (
          <p role="status" className="flex items-center gap-1.5 text-xs text-success">
            <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />
            {actionNotice}
          </p>
        ) : null}

        {actionError && !disconnectOpen ? (
          <p role="alert" className="text-xs text-destructive">
            {actionError}
          </p>
        ) : null}

        {canManage ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            {isConnected ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={handleVerify}
              >
                <RefreshCw className={cn("size-3.5", pending && "animate-spin")} aria-hidden />
                {pending ? "Verifying…" : "Verify"}
              </Button>
            ) : null}

            {isConnected && account.platform === "FACEBOOK" && !isFacebookPublishReady && providerConfigured ? (
              <Button asChild size="sm">
                <a href="/api/integrations/facebook/start?intent=publish_upgrade">
                  Enable publishing
                </a>
              </Button>
            ) : null}

            {isConnected && providerConfigured && reconnectHref ? (
              <Button asChild variant="secondary" size="sm">
                <a href={reconnectHref}>
                  <ArrowLeftRight className="size-3.5" aria-hidden />
                  {account.platform === "FACEBOOK" ? "Change Page" : "Change account"}
                </a>
              </Button>
            ) : null}

            {(needsReauth || isDisconnected) && reconnectHref ? (
              providerConfigured ? (
                <Button asChild variant="secondary" size="sm">
                  <a href={reconnectHref}>
                    <RefreshCw className="size-3.5" aria-hidden />
                    Reconnect
                  </a>
                </Button>
              ) : (
                <Button variant="secondary" size="sm" disabled title="Configure provider credentials on the server to reconnect.">
                  Reconnect
                </Button>
              )
            ) : null}

            {!isDisconnected ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={pending}
                className="ml-auto text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                onClick={() => {
                  setActionError(null);
                  setDisconnectOpen(true);
                }}
              >
                <Unplug className="size-3.5" aria-hidden />
                Disconnect
              </Button>
            ) : null}
          </div>
        ) : null}
      </Card>

      <Dialog open={disconnectOpen} onOpenChange={setDisconnectOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Disconnect {account.displayName}?</DialogTitle>
            <DialogDescription>
              This revokes and clears the encrypted {meta.label} credentials stored in SocialFusion.
              Existing workspace posts, target records, and organization data will be preserved.
            </DialogDescription>
          </DialogHeader>

          {actionError ? <FormAlert>{actionError}</FormAlert> : null}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="button" variant="destructive" disabled={pending} onClick={handleDisconnect}>
              {pending ? "Disconnecting…" : "Disconnect account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
