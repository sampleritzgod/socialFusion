"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { FlaskConical, Pencil, Power, Trash2, TriangleAlert } from "lucide-react";
import { FormAlert } from "@/components/shared/form-alert";
import { FormField } from "@/components/shared/form-field";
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
import { useFocusFirstInvalid } from "@/hooks/use-focus-first-invalid";
import { cn } from "@/lib/utils";
import { firstError } from "@/lib/validation";
import { displayNameSchema, handleInputSchema } from "@/schemas/social-account";
import {
  deleteSocialAccountAction,
  toggleSocialAccountStatusAction,
  updateSocialAccountAction,
} from "./actions";
import { PlatformIcon } from "./platform-icon";

export type SocialAccountCardData = {
  id: string;
  platform: SupportedPlatform;
  mode: "LIVE" | "DEMO";
  displayName: string;
  handle: string | null;
  status: "ACTIVE" | "REAUTH_REQUIRED" | "REVOKED" | "DISABLED";
  createdAtLabel: string;
  addedByLabel: string;
  referenceCount: number;
};

function EditAccountForm({
  account,
  onDone,
}: {
  account: SocialAccountCardData;
  onDone: () => void;
}) {
  const [state, action, pending] = useActionState(updateSocialAccountAction, {});
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstInvalid(formRef, state);

  useEffect(() => {
    if (state.ok) onDone();
  }, [state, onDone]);

  const meta = PLATFORM_META[account.platform];

  return (
    <form ref={formRef} action={action} className="grid gap-4">
      <input type="hidden" name="accountId" value={account.id} />

      {state.message ? <FormAlert>{state.message}</FormAlert> : null}

      <div className="flex items-center gap-2.5 rounded-xl border border-border bg-secondary/45 px-3 py-2.5 text-xs">
        <span className="flex size-7 items-center justify-center rounded-lg bg-accent text-accent-foreground dark:text-[#5EBE97]">
          <PlatformIcon platform={account.platform} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-foreground">{meta.label}</p>
          <p className="text-muted-foreground">
            {account.mode === "DEMO" ? "Simulated Demo Mode · Platform cannot be changed" : "Connected account"}
          </p>
        </div>
        {account.mode === "DEMO" ? (
          <Badge variant="warning" className="shrink-0">
            Demo
          </Badge>
        ) : null}
      </div>

      <FormField
        name="displayName"
        label="Display name"
        required
        maxLength={80}
        defaultValue={state.values?.displayName ?? account.displayName}
        serverError={state.fieldErrors?.displayName?.[0]}
        validate={(value) => firstError(displayNameSchema, value)}
      />

      <FormField
        name="handle"
        label="Username or handle"
        maxLength={52}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        placeholder={meta.handlePrefix ? `${meta.handlePrefix}${meta.handlePlaceholder}` : meta.handlePlaceholder}
        hint="Optional. Leading @ is removed and formatted automatically."
        defaultValue={state.values?.handle ?? account.handle ?? ""}
        serverError={state.fieldErrors?.handle?.[0]}
        validate={(value) => firstError(handleInputSchema, value)}
      />

      <DialogFooter className="pt-1">
        <DialogClose asChild>
          <Button type="button" variant="outline" disabled={pending}>
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={pending} aria-disabled={pending}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function AccountCard({
  account,
  canManage,
}: {
  account: SocialAccountCardData;
  canManage: boolean;
}) {
  const [editOpen, setEditOpen] = useState(false);
  const [editFormKey, setEditFormKey] = useState(0);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const meta = PLATFORM_META[account.platform];
  const formattedHandle = formatAccountHandle(account.platform, account.handle);
  const isActive = account.status === "ACTIVE";
  const isDemo = account.mode === "DEMO";

  function handleToggleStatus() {
    setActionError(null);
    const fd = new FormData();
    fd.set("accountId", account.id);
    fd.set("status", isActive ? "DISABLED" : "ACTIVE");
    startTransition(async () => {
      const res = await toggleSocialAccountStatusAction(fd);
      if (!res.ok && res.message) {
        setActionError(res.message);
      }
    });
  }

  function handleDelete() {
    setActionError(null);
    const fd = new FormData();
    fd.set("accountId", account.id);
    startTransition(async () => {
      const res = await deleteSocialAccountAction(fd);
      if (res.ok) {
        setDeleteOpen(false);
      } else if (res.message) {
        setActionError(res.message);
      }
    });
  }

  return (
    <>
      <Card
        className={cn(
          "h-full gap-4 p-5 hover:border-primary/25 dark:hover:border-[#5EBE97]/25",
          !isActive && "opacity-90",
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground ring-1 ring-inset ring-primary/15 dark:text-[#5EBE97] dark:ring-[#5EBE97]/25">
              <PlatformIcon platform={account.platform} className="size-5" />
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-[15px] font-semibold tracking-[-0.01em] text-foreground">
                {account.displayName}
              </h3>
              <p className="truncate text-xs text-muted-foreground">
                {meta.label}
                {formattedHandle ? ` · ${formattedHandle}` : " · No handle set"}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isDemo ? (
            <Badge variant="warning" className="gap-1">
              <FlaskConical className="size-3" aria-hidden />
              Demo — simulated
            </Badge>
          ) : (
            <Badge variant="default">Live</Badge>
          )}
          <Badge variant={isActive ? "success" : "muted"}>
            {isActive
              ? "Active"
              : account.status === "DISABLED"
                ? "Disabled"
                : account.status === "REAUTH_REQUIRED"
                  ? "Re-auth needed"
                  : "Revoked"}
          </Badge>
        </div>

        <dl className="mt-auto grid gap-1.5 border-t border-border pt-3 text-xs text-muted-foreground">
          <div className="flex items-center justify-between gap-2">
            <dt>Connection</dt>
            <dd className="font-medium text-foreground/85">
              {isDemo ? "Simulated · No live OAuth" : "OAuth"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt>Added by</dt>
            <dd className="truncate">{account.addedByLabel}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt>Created</dt>
            <dd className="tabular-nums">{account.createdAtLabel}</dd>
          </div>
        </dl>

        {actionError && !deleteOpen ? (
          <p role="alert" className="text-xs text-destructive">
            {actionError}
          </p>
        ) : null}

        {canManage ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => {
                setActionError(null);
                setEditFormKey((k) => k + 1);
                setEditOpen(true);
              }}
            >
              <Pencil className="size-3.5" aria-hidden />
              Edit
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={pending}
              onClick={handleToggleStatus}
            >
              <Power className="size-3.5" aria-hidden />
              {pending ? "Updating…" : isActive ? "Deactivate" : "Reactivate"}
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              aria-label={`Delete ${account.displayName}`}
              className="ml-auto text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              onClick={() => {
                setActionError(null);
                setDeleteOpen(true);
              }}
            >
              <Trash2 className="size-3.5" aria-hidden />
              <span className="sr-only sm:not-sr-only">Delete</span>
            </Button>
          </div>
        ) : null}
      </Card>

      {/* Edit Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit demo account</DialogTitle>
            <DialogDescription>
              Update the display name or handle for this simulated workspace account.
            </DialogDescription>
          </DialogHeader>
          <EditAccountForm key={editFormKey} account={account} onDone={() => setEditOpen(false)} />
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {account.displayName}?</DialogTitle>
            <DialogDescription>
              This permanently removes this simulated {meta.label} account from your workspace. This action
              cannot be undone.
            </DialogDescription>
          </DialogHeader>

          {account.referenceCount > 0 ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-xs leading-relaxed text-foreground">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
              <p>
                This account is referenced by{" "}
                <span className="font-semibold">{account.referenceCount}</span> existing record
                {account.referenceCount === 1 ? "" : "s"} and cannot be deleted. Deactivate it instead to
                preserve history.
              </p>
            </div>
          ) : null}

          {actionError ? <FormAlert>{actionError}</FormAlert> : null}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant="destructive"
              disabled={pending || account.referenceCount > 0}
              onClick={handleDelete}
            >
              {pending ? "Deleting…" : "Delete account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
