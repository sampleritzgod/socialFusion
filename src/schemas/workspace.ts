import { z } from "zod";

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2, "Use at least 2 characters").max(60, "Use 60 characters or fewer"),
});

export const switchWorkspaceSchema = z.object({
  organizationId: z
    .string()
    .trim()
    .min(1, "Workspace ID is required")
    .max(64, "Invalid workspace ID")
    .regex(/^[a-zA-Z0-9_-]+$/, "Invalid workspace ID"),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;
export type SwitchWorkspaceInput = z.infer<typeof switchWorkspaceSchema>;
