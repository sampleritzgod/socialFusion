import { z } from "zod";

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2, "Use at least 2 characters").max(60, "Use 60 characters or fewer"),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;
