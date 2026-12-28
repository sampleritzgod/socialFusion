"use client";

import { useActionState, useRef } from "react";
import { Building2 } from "lucide-react";
import { FormAlert } from "@/components/shared/form-alert";
import { FormField } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useFocusFirstInvalid } from "@/hooks/use-focus-first-invalid";
import { firstError } from "@/lib/validation";
import { createWorkspaceSchema } from "@/schemas/workspace";
import { createWorkspaceAction } from "./actions";

/** Single setup action shown only when the authenticated user has no organization yet. */
export function BusinessSetupCard() {
  const [state, action, pending] = useActionState(createWorkspaceAction, {});
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstInvalid(formRef, state);

  return (
    <Card className="mx-auto max-w-md">
      <CardHeader className="items-center text-center">
        <span className="mb-2 flex size-11 items-center justify-center rounded-xl bg-accent text-primary ring-1 ring-inset ring-primary/15 dark:text-[#5EBE97] dark:ring-[#5EBE97]/25">
          <Building2 className="size-5" aria-hidden />
        </span>
        <CardTitle className="text-[17px]">Set up your business</CardTitle>
        <CardDescription>
          Add your business name to start connecting channels and creating posts.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form ref={formRef} action={action} className="grid gap-4">
          {state.message ? <FormAlert>{state.message}</FormAlert> : null}
          <FormField
            name="name"
            label="Business name"
            required
            maxLength={60}
            autoComplete="organization"
            defaultValue={state.values?.name}
            serverError={state.fieldErrors?.name?.[0]}
            validate={(v) => firstError(createWorkspaceSchema.shape.name, v)}
          />
          <Button type="submit" disabled={pending}>
            {pending ? "Creating…" : "Create business"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
