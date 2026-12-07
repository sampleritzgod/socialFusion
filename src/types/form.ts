/** Shape returned by every form server action (consumed with useActionState). */
export type FormState = {
  ok?: boolean;
  /** Form-level message (not tied to a single field). */
  message?: string;
  fieldErrors?: Partial<Record<string, string[]>>;
  /** Echoed non-sensitive values so inputs survive a failed submit. Never include passwords. */
  values?: Partial<Record<string, string>>;
};
