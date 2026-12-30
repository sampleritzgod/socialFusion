"use client";

import { useActionState, useState } from "react";
import { Check } from "lucide-react";
import { FormAlert } from "@/components/shared/form-alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { cancelInstagramAccountSelectionAction, confirmInstagramAccountAction } from "./actions";
import { PlatformIcon } from "./platform-icon";

export type SelectableInstagramAccount = {
  platformAccountId: string;
  displayName: string;
  username: string;
  accountType: "BUSINESS" | "CREATOR";
};

/**
 * Displays verified Instagram Business/Creator accounts returned during Meta
 * Unified Login / Business Login so the admin can explicitly choose which
 * account to connect. Access tokens stay encrypted on the server and are never
 * passed to this component.
 */
export function InstagramAccountSelectorDialog({
  accounts,
  connectedAccountIds = [],
}: {
  accounts: SelectableInstagramAccount[];
  connectedAccountIds?: string[];
}) {
  const [selectedAccountId, setSelectedAccountId] = useState(
    accounts[0]?.platformAccountId ?? "",
  );
  const [state, action, pending] = useActionState(confirmInstagramAccountAction, {});
  const connectedSet = new Set(connectedAccountIds);
  const isSelectedConnected = connectedSet.has(selectedAccountId);

  return (
    <Dialog open>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Select an Instagram account</DialogTitle>
          <DialogDescription>
            Choose which Instagram Professional account (Business or Creator) to verify and connect
            to your business. Personal accounts are not supported.
          </DialogDescription>
        </DialogHeader>

        <form action={action} className="grid gap-4">
          {state.message ? <FormAlert>{state.message}</FormAlert> : null}

          <fieldset className="grid max-h-72 gap-2 overflow-y-auto pr-1">
            <legend className="sr-only">Authorized Instagram Professional accounts</legend>
            {accounts.map((account) => {
              const selected = account.platformAccountId === selectedAccountId;
              return (
                <label
                  key={account.platformAccountId}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 transition-colors duration-150",
                    selected
                      ? "border-primary/40 bg-accent text-accent-foreground dark:border-[#5EBE97]/40"
                      : "border-border bg-card text-foreground hover:bg-secondary/60",
                  )}
                >
                  <input
                    type="radio"
                    name="accountId"
                    value={account.platformAccountId}
                    checked={selected}
                    onChange={() => setSelectedAccountId(account.platformAccountId)}
                    className="sr-only"
                  />
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
                    <PlatformIcon platform="INSTAGRAM" className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {account.displayName}
                      </p>
                      {connectedSet.has(account.platformAccountId) ? (
                        <Badge variant="success" className="shrink-0">
                          Connected
                        </Badge>
                      ) : null}
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {account.accountType === "CREATOR" ? "Creator" : "Business"}
                      {account.username ? ` · @${account.username}` : ""}
                    </p>
                  </div>
                  {selected ? (
                    <Check className="size-4 shrink-0 text-primary dark:text-[#5EBE97]" aria-hidden />
                  ) : null}
                </label>
              );
            })}
          </fieldset>

          <DialogFooter>
            <Button
              type="submit"
              formAction={cancelInstagramAccountSelectionAction}
              variant="outline"
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !selectedAccountId}>
              {pending
                ? "Verifying account…"
                : isSelectedConnected
                  ? "Update selected account"
                  : "Connect selected account"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
