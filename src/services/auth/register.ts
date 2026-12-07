import "server-only";
import { getDb } from "@/lib/db";
import { hashPassword } from "./password";
import { createOrganizationWithOwner } from "@/services/workspace/workspace-service";
import type { RegisterInput } from "@/schemas/auth";

export class EmailTakenError extends Error {
  constructor() {
    super("Email already registered");
    this.name = "EmailTakenError";
  }
}

/** Creates the user and their first workspace atomically. */
export async function registerUser(input: RegisterInput) {
  const db = getDb();

  const existing = await db.user.findUnique({ where: { email: input.email }, select: { id: true } });
  if (existing) throw new EmailTakenError();

  const passwordHash = await hashPassword(input.password);

  try {
    return await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: input.email, name: input.name, passwordHash },
        select: { id: true },
      });
      const organization = await createOrganizationWithOwner(tx, user.id, `${input.name}'s workspace`);
      return { userId: user.id, organizationId: organization.id };
    });
  } catch (err) {
    // Lost a race with a concurrent signup using the same email.
    if (typeof err === "object" && err !== null && "code" in err && err.code === "P2002") {
      throw new EmailTakenError();
    }
    throw err;
  }
}
