"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { FlaskConical, Plus } from "lucide-react";
import { FormAlert } from "@/components/shared/form-alert";
import { FormField } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  PLATFORM_META,
  SUPPORTED_PLATFORMS,
  type SupportedPlatform,
} from "@/config/platforms";
import { useFocusFirstInvalid } from "@/hooks/use-focus-first-invalid";
import { cn } from "@/lib/utils";
import { firstError } from "@/lib/validation";
import { displayNameSchema, handleInputSchema } from "@/schemas/social-account";
import { createDemoSocialAccountAction } from "./actions";
import { PlatformIcon } from "./platform-icon";

function AddDemoAccountForm({ onDone }: { onDone: () => void }) {
  const [state, action, pending] = useActionState(createDemoSocialAccountAction, {});
  const [platform, setPlatform] = useState<SupportedPlatform>(
    (state.values?.platform as SupportedPlatform | undefined) ?? "INSTAGRAM",
  );
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstInvalid(formRef, state);

  useEffect(() => {
    if (state.ok) onDone();
  }, [state, onDone]);

  const meta = PLATFORM_META[platform];

  return (
    <form ref={formRef} action={action} className="grid gap-4">
      <div className="flex items-start gap-2.5 rounded-xl border border-warning/25 bg-warning/10 px-3.5 py-2.5 text-xs leading-relaxed text-foreground">
        <FlaskConical className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
        <p>
          <span className="font-semibold">Simulated Demo Mode:</span> No OAuth login, password, access
          token, or real social platform connection is performed.
        </p>
      </div>

      {state.message ? <FormAlert>{state.message}</FormAlert> : null}

      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium text-foreground">Platform *</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {SUPPORTED_PLATFORMS.map((id) => {
            const option = PLATFORM_META[id];
            const selected = id === platform;
            return (
              <label
                key={id}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-medium transition-[border-color,background-color,box-shadow] duration-150",
                  selected
                    ? "border-primary/40 bg-accent text-accent-foreground shadow-[0_1px_2px_rgba(7,29,22,0.06)] dark:border-[#5EBE97]/40 dark:text-[#5EBE97]"
                    : "border-border bg-card text-muted-foreground hover:border-primary/25 hover:bg-secondary/60 hover:text-foreground dark:bg-secondary/35",
                )}
              >
                <input
                  type="radio"
                  name="platform"
                  value={id}
                  checked={selected}
                  onChange={() => setPlatform(id)}
                  className="sr-only"
                />
                <PlatformIcon platform={id} className="size-4" />
                <span className="truncate">{option.shortLabel}</span>
              </label>
            );
          })}
        </div>
        {state.fieldErrors?.platform?.[0] ? (
          <p className="text-xs text-destructive" aria-live="polite">
            {state.fieldErrors.platform[0]}
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">{meta.demoDescription}</p>
      </fieldset>

      <FormField
        name="displayName"
        label="Display name"
        required
        maxLength={80}
        placeholder="e.g. Acme Studio"
        defaultValue={state.values?.displayName}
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
        defaultValue={state.values?.handle}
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
          {pending ? "Saving…" : "Save demo account"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function AddDemoAccountDialog({
  disabled = false,
  disabledReason,
}: {
  disabled?: boolean;
  disabledReason?: string;
}) {
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      setFormKey((k) => k + 1);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button disabled={disabled} title={disabled ? disabledReason : undefined}>
          <Plus aria-hidden />
          Add demo account
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add demo social account</DialogTitle>
          <DialogDescription>
            Create a workspace-scoped simulated account for testing content planning workflows.
          </DialogDescription>
        </DialogHeader>
        <AddDemoAccountForm key={formKey} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
