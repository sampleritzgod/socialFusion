"use client";

import { useActionState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/shared/form-alert";
import { FormField, PasswordField } from "@/components/shared/form-field";
import { useFocusFirstInvalid } from "@/hooks/use-focus-first-invalid";
import { firstError } from "@/lib/validation";
import { emailSchema, loginSchema } from "@/schemas/auth";
import { loginAction } from "./actions";

export function LoginForm() {
  const [state, action, pending] = useActionState(loginAction, {});
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstInvalid(formRef, state);

  return (
    <form ref={formRef} action={action} method="post" aria-labelledby="login-heading" className="grid gap-4">
      {state.message ? <FormAlert>{state.message}</FormAlert> : null}

      <FormField
        name="email"
        label="Email"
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
        autoComplete="current-password"
        enterKeyHint="done"
        serverError={state.fieldErrors?.password?.[0]}
        validate={(v) => firstError(loginSchema.shape.password, v)}
      />

      <Button type="submit" disabled={pending} aria-disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
