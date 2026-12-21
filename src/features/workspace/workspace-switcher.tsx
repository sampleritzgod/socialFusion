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
    <form ref={formRef} action={action} method="post" className="grid gap-4">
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
}: {
  workspaces: WorkspaceOption[];
  activeId: string | null;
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
          <Button variant="outline" size="sm" className="max-w-56 justify-start">
            <Building2 aria-hidden />
            <span className="truncate">{active?.name ?? "No workspace"}</span>
            <ChevronsUpDown className="ml-auto opacity-60" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
          {workspaces.map((w) => (
            <DropdownMenuItem
              key={w.id}
              disabled={switching}
              onSelect={(e) => {
                e.preventDefault();
                handleSwitch(w.id);
              }}
            >
              <span className="flex-1 truncate text-left">{w.name}</span>
              <span className="text-xs text-muted-foreground capitalize">{w.role.toLowerCase()}</span>
              {w.id === activeId ? <Check className="size-4" aria-label="Current workspace" /> : null}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setCreateOpen(true)}>
            <Plus className="size-4" aria-hidden />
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
