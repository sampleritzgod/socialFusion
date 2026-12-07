import type { z } from "zod";

/** First validation message for a value, or undefined when valid. Used for on-blur feedback. */
export function firstError(schema: z.ZodType, value: string): string | undefined {
  const result = schema.safeParse(value);
  return result.success ? undefined : result.error.issues[0]?.message;
}
