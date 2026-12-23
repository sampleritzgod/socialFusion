import { z } from "zod";

export const socialAccountIdSchema = z
  .string()
  .trim()
  .min(1, "Account ID is required")
  .max(64, "Invalid account ID")
  .regex(/^[a-zA-Z0-9_-]+$/, "Invalid account ID");

export const facebookPageIdSchema = z
  .string()
  .trim()
  .min(1, "Select a Facebook Page")
  .max(64, "Invalid Facebook Page ID")
  .regex(/^[0-9]+$/, "Invalid Facebook Page ID");

export const confirmFacebookPageSchema = z.object({
  pageId: facebookPageIdSchema,
});

export const verifySocialAccountSchema = z.object({
  accountId: socialAccountIdSchema,
});

export const disconnectSocialAccountSchema = z.object({
  accountId: socialAccountIdSchema,
});

export type ConfirmFacebookPageInput = z.infer<typeof confirmFacebookPageSchema>;
export type VerifySocialAccountInput = z.infer<typeof verifySocialAccountSchema>;
export type DisconnectSocialAccountInput = z.infer<typeof disconnectSocialAccountSchema>;
