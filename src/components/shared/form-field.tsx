"use client";

import { useId, useRef, useState } from "react";
import { CircleAlert, Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type FormFieldProps = Omit<React.ComponentProps<"input">, "id" | "name"> & {
  name: string;
  label: string;
  hint?: string;
  /** Error returned by the server action for this field. */
  serverError?: string;
  /** Client-side check run on blur (only after the user edited the field). */
  validate?: (value: string) => string | undefined;
  endAdornment?: React.ReactNode;
};

/**
 * Accessible labelled input. Errors appear after interaction (blur) or after a
 * server response, clear as soon as the user edits, and are linked with
 * aria-describedby / aria-invalid inside a polite live region.
 */
export function FormField({
  name,
  label,
  hint,
  serverError,
  validate,
  endAdornment,
  required,
  onBlur,
  onInput,
  ...inputProps
}: FormFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const edited = useRef(false);
  const [clientError, setClientError] = useState<string>();
  const [dismissedServerError, setDismissedServerError] = useState<string>();

  const visibleServerError = serverError && serverError !== dismissedServerError ? serverError : undefined;
  const error = clientError ?? visibleServerError;

  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>
        {label}
        {required ? <span aria-hidden="true"> *</span> : null}
      </Label>
      <div className="relative">
        <Input
          {...inputProps}
          id={id}
          name={name}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={[hint ? hintId : null, errorId].filter(Boolean).join(" ")}
          className={endAdornment ? "pr-11" : undefined}
          onInput={(e) => {
            edited.current = true;
            setClientError(undefined);
            setDismissedServerError(serverError);
            onInput?.(e);
          }}
          onBlur={(e) => {
            if (edited.current && validate) setClientError(validate(e.currentTarget.value));
            onBlur?.(e);
          }}
        />
        {endAdornment ? <div className="absolute inset-y-0 right-0 flex items-center pr-1">{endAdornment}</div> : null}
      </div>
      {hint ? (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      <p id={errorId} aria-live="polite" className="flex min-h-0 items-start gap-1.5 text-xs text-destructive">
        {error ? (
          <>
            <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
            <span>{error}</span>
          </>
        ) : null}
      </p>
    </div>
  );
}

export function PasswordField({
  autoComplete,
  ...props
}: Omit<FormFieldProps, "type" | "endAdornment" | "autoComplete"> & {
  autoComplete: "current-password" | "new-password";
}) {
  const [visible, setVisible] = useState(false);

  return (
    <FormField
      {...props}
      autoComplete={autoComplete}
      type={visible ? "text" : "password"}
      endAdornment={
        <button
          type="button"
          aria-pressed={visible}
          aria-label="Show password"
          onClick={() => setVisible((v) => !v)}
          className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground"
        >
          {visible ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
        </button>
      }
    />
  );
}
