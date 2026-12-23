"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Building2, Check, ChevronsUpDown, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FormAlert } from "@/components/shared/form-alert";
import { FormField } from "@/components/shared/form-field";
import { useFocusFirstInvalid } from "@/hooks/use-focus-first-invalid";
import { firstError } from "@/lib/validation";
import { createWorkspaceSchema } from "@/schemas/workspace";
import { createWorkspaceAction, switchWorkspaceAction } from "./actions";

export type WorkspaceOption = { id: string; name: string; role: string };

function CreateWorkspaceForm({ onDone }: { onDone: () => void }) {
  const [state, action, pending] = useActionState(createWorkspaceAction, {});
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstInvalid(formRef, state);

  useEffect(() => {
    if (state.ok) onDone();
  }, [state, onDone]);

  return (
    <form ref={formRef} action={action} className="grid gap-4">
      {state.message ? <FormAlert>{state.message}</FormAlert> : null}
      <FormField
        name="name"
        label="Workspace name"
        required
        maxLength={60}
        autoComplete="organization"
        defaultValue={state.values?.name}
        serverError={state.fieldErrors?.name?.[0]}
        validate={(v) => firstError(createWorkspaceSchema.shape.name, v)}
      />
      <Button type="submit" disabled={pending}>
        {pending ? "Creating…" : "Create workspace"}
      </Button>
    </form>
  );
}

export function WorkspaceSwitcher({
  workspaces,
  activeId,
  variant = "topbar",
}: {
  workspaces: WorkspaceOption[];
  activeId: string | null;
  variant?: "topbar" | "sidebar";
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [switching, startSwitchTransition] = useTransition();
  const active = workspaces.find((w) => w.id === activeId);

  function handleSwitch(organizationId: string) {
    const fd = new FormData();
    fd.set("organizationId", organizationId);
    startSwitchTransition(() => {
      void switchWorkspaceAction(fd);
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {variant === "sidebar" ? (
            <Button
              variant="outline"
              className="h-12 w-full justify-start gap-2.5 rounded-xl border-border bg-secondary/45 px-2.5 text-left shadow-none hover:bg-secondary/80 hover:text-foreground"
            >
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent text-xs font-semibold text-accent-foreground ring-1 ring-inset ring-primary/15 dark:text-[#5EBE97] dark:ring-[#5EBE97]/25">
                {active ? active.name.slice(0, 1).toUpperCase() : <Building2 className="size-3.5" aria-hidden />}
              </span>
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <span className="truncate text-[13px] font-semibold text-foreground">
                  {active?.name ?? "No workspace"}
                </span>
                <span className="truncate text-[11px] font-normal text-muted-foreground capitalize">
                  {active ? `${active.role.toLowerCase()} · Switch workspace` : "Create workspace"}
                </span>
              </span>
              <ChevronsUpDown className="ml-auto size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="h-9 max-w-[200px] justify-start gap-2 rounded-[10px] border-border bg-card px-2.5 shadow-[0_1px_2px_rgba(20,45,46,0.03)] hover:bg-secondary/70 hover:text-foreground sm:max-w-[260px]"
            >
              <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-accent text-[11px] font-semibold text-primary">
                {active ? active.name.slice(0, 1).toUpperCase() : <Building2 className="size-3.5" aria-hidden />}
              </span>
              <span className="truncate text-[13px] font-medium text-foreground">
                {active?.name ?? "No workspace"}
              </span>
              {active ? (
                <span className="hidden rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground capitalize sm:inline">
                  {active.role.toLowerCase()}
                </span>
              ) : null}
              <ChevronsUpDown className="ml-auto size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            </Button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className={variant === "sidebar" ? "w-[236px] rounded-xl p-1.5" : "w-64 rounded-xl p-1.5"}
        >
          <DropdownMenuLabel className="text-[11px] font-semibold tracking-wider uppercase">
            Workspaces
          </DropdownMenuLabel>
          {workspaces.map((w) => (
            <DropdownMenuItem
              key={w.id}
              disabled={switching}
              className="gap-2.5 rounded-lg py-2"
              onSelect={(e) => {
                e.preventDefault();
                handleSwitch(w.id);
              }}
            >
              <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-accent text-[11px] font-semibold text-primary">
                {w.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="flex-1 truncate text-left font-medium">{w.name}</span>
              <span className="text-[11px] text-muted-foreground capitalize">{w.role.toLowerCase()}</span>
              {w.id === activeId ? (
                <Check className="size-4 shrink-0 text-primary" aria-label="Current workspace" />
              ) : null}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem className="gap-2.5 rounded-lg py-2 font-medium" onSelect={() => setCreateOpen(true)}>
            <Plus className="size-4 text-muted-foreground" aria-hidden />
            Create workspace
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create workspace</DialogTitle>
            <DialogDescription>
              A workspace holds its own social accounts, posts and team. You&apos;ll be its owner.
            </DialogDescription>
          </DialogHeader>
          <CreateWorkspaceForm onDone={() => setCreateOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}
