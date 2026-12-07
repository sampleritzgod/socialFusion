"use client";

import { useActionState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/shared/form-alert";
import { FormField, PasswordField } from "@/components/shared/form-field";
import { useFocusFirstInvalid } from "@/hooks/use-focus-first-invalid";
import { firstError } from "@/lib/validation";
import { emailSchema, passwordSchema, registerSchema } from "@/schemas/auth";
import { registerAction } from "./actions";

export function RegisterForm() {
  const [state, action, pending] = useActionState(registerAction, {});
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstInvalid(formRef, state);

  return (
    <form ref={formRef} action={action} method="post" aria-labelledby="register-heading" className="grid gap-4">
      {state.message ? <FormAlert>{state.message}</FormAlert> : null}

      <FormField
        name="name"
        label="Full name"
        required
        autoComplete="name"
        maxLength={80}
        enterKeyHint="next"
        defaultValue={state.values?.name}
        serverError={state.fieldErrors?.name?.[0]}
        validate={(v) => firstError(registerSchema.shape.name, v)}
      />
      <FormField
        name="email"
        label="Work email"
        type="email"
        required
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="next"
        defaultValue={state.values?.email}
        serverError={state.fieldErrors?.email?.[0]}
        validate={(v) => firstError(emailSchema, v)}
      />
      <PasswordField
        name="password"
        label="Password"
        required
        autoComplete="new-password"
        minLength={10}
        maxLength={128}
        enterKeyHint="done"
        hint="At least 10 characters."
        serverError={state.fieldErrors?.password?.[0]}
        validate={(v) => firstError(passwordSchema, v)}
      />

      <Button type="submit" disabled={pending} aria-disabled={pending}>
        {pending ? "Creating account…" : "Create account"}
      </Button>
    </form>
  );
}
