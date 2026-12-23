import { z } from "zod";
import { SUPPORTED_PLATFORMS } from "@/config/platforms";

export const platformSchema = z.enum(SUPPORTED_PLATFORMS, {
  message: "Select a supported social platform",
});

export const socialAccountIdSchema = z
  .string()
  .trim()
  .min(1, "Account ID is required")
  .max(64, "Invalid account ID")
  .regex(/^[a-zA-Z0-9_-]+$/, "Invalid account ID");

export const displayNameSchema = z
  .string()
  .trim()
  .min(2, "Use at least 2 characters")
  .max(80, "Use 80 characters or fewer");

/**
 * Optional handle input: trims whitespace, strips leading `@`, converts blank
 * strings to `null`, and validates allowed characters when non-empty.
 */
export const handleInputSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/^@+/, ""))
  .superRefine((value, ctx) => {
    if (value.length === 0) return;
    if (value.length < 2) {
      ctx.addIssue({ code: "custom", message: "Handle must be at least 2 characters" });
      return;
    }
    if (value.length > 50) {
      ctx.addIssue({ code: "custom", message: "Handle must be 50 characters or fewer" });
      return;
    }
    if (!/^[a-zA-Z0-9._-]+$/.test(value)) {
      ctx.addIssue({
        code: "custom",
        message: "Use letters, numbers, dots, underscores, or hyphens only",
      });
    }
  })
  .transform((value) => (value.length === 0 ? null : value));

export const createDemoSocialAccountSchema = z.object({
  platform: platformSchema,
  displayName: displayNameSchema,
  handle: handleInputSchema,
});

export const updateSocialAccountSchema = z.object({
  accountId: socialAccountIdSchema,
  displayName: displayNameSchema,
  handle: handleInputSchema,
});

export const toggleSocialAccountStatusSchema = z.object({
  accountId: socialAccountIdSchema,
  status: z.enum(["ACTIVE", "DISABLED"], { message: "Invalid account status" }),
});

export const deleteSocialAccountSchema = z.object({
  accountId: socialAccountIdSchema,
});

export type CreateDemoSocialAccountInput = z.infer<typeof createDemoSocialAccountSchema>;
export type UpdateSocialAccountInput = z.infer<typeof updateSocialAccountSchema>;
export type ToggleSocialAccountStatusInput = z.infer<typeof toggleSocialAccountStatusSchema>;
export type DeleteSocialAccountInput = z.infer<typeof deleteSocialAccountSchema>;
