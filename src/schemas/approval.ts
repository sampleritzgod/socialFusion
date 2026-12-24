import { z } from "zod";

export const APPROVAL_COMMENT_MAX = 1000;
export const APPROVAL_REJECT_REASON_MIN = 3;

export const approvePostSchema = z.object({
  comment: z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || val.length <= APPROVAL_COMMENT_MAX, {
      message: `Approval note must be ${APPROVAL_COMMENT_MAX} characters or fewer.`,
    }),
});

export const rejectPostSchema = z.object({
  comment: z
    .string({ message: "A rejection reason is required." })
    .trim()
    .min(
      APPROVAL_REJECT_REASON_MIN,
      `Please provide a rejection reason (at least ${APPROVAL_REJECT_REASON_MIN} characters).`,
    )
    .max(APPROVAL_COMMENT_MAX, `Rejection reason must be ${APPROVAL_COMMENT_MAX} characters or fewer.`),
});

export type ApprovePostInput = z.infer<typeof approvePostSchema>;
export type RejectPostInput = z.infer<typeof rejectPostSchema>;
