"use client";

import { useActionState, useState } from "react";
import { Check } from "lucide-react";
import { FormAlert } from "@/components/shared/form-alert";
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
import { cancelFacebookPageSelectionAction, confirmFacebookPageAction } from "./actions";
import { PlatformIcon } from "./platform-icon";

export type SelectableFacebookPage = {
  pageId: string;
  name: string;
  username: string | null;
  category: string | null;
};

/**
 * Displays verified Facebook Pages returned during OAuth so the admin can
 * explicitly choose which Page to connect. Access tokens stay encrypted on the
 * server and are never passed to this component.
 */
export function FacebookPageSelectorDialog({
  pages,
}: {
  pages: SelectableFacebookPage[];
}) {
  const [selectedPageId, setSelectedPageId] = useState(pages[0]?.pageId ?? "");
  const [state, action, pending] = useActionState(confirmFacebookPageAction, {});

  return (
    <Dialog open>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Select a Facebook Page</DialogTitle>
          <DialogDescription>
            Choose which manageable Facebook Page to verify and connect to this workspace. Personal
            profiles are not supported.
          </DialogDescription>
        </DialogHeader>

        <form action={action} className="grid gap-4">
          {state.message ? <FormAlert>{state.message}</FormAlert> : null}

          <fieldset className="grid max-h-72 gap-2 overflow-y-auto pr-1">
            <legend className="sr-only">Manageable Facebook Pages</legend>
            {pages.map((page) => {
              const selected = page.pageId === selectedPageId;
              return (
                <label
                  key={page.pageId}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 transition-colors duration-150",
                    selected
                      ? "border-primary/40 bg-accent text-accent-foreground dark:border-[#5EBE97]/40"
                      : "border-border bg-card text-foreground hover:bg-secondary/60",
                  )}
                >
                  <input
                    type="radio"
                    name="pageId"
                    value={page.pageId}
                    checked={selected}
                    onChange={() => setSelectedPageId(page.pageId)}
                    className="sr-only"
                  />
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
                    <PlatformIcon platform="FACEBOOK" className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-foreground">{page.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {page.category ?? "Facebook Page"}
                      {page.username ? ` · @${page.username}` : ""}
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
              formAction={cancelFacebookPageSelectionAction}
              variant="outline"
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !selectedPageId}>
              {pending ? "Verifying Page…" : "Connect selected Page"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
