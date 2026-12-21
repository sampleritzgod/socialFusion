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

function isEmailUniqueViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null || !("code" in err) || err.code !== "P2002") {
    return false;
  }
  const meta = "meta" in err && typeof err.meta === "object" && err.meta !== null ? err.meta : null;
  if (!meta) return true;

  const targetFields: string[] = [];
  if ("target" in meta) {
    if (Array.isArray(meta.target)) {
      targetFields.push(...meta.target.filter((t): t is string => typeof t === "string"));
    } else if (typeof meta.target === "string") {
      targetFields.push(meta.target);
    }
  }
  if (
    "driverAdapterError" in meta &&
    typeof meta.driverAdapterError === "object" &&
    meta.driverAdapterError !== null &&
    "cause" in meta.driverAdapterError &&
    typeof meta.driverAdapterError.cause === "object" &&
    meta.driverAdapterError.cause !== null &&
    "constraint" in meta.driverAdapterError.cause &&
    typeof meta.driverAdapterError.cause.constraint === "object" &&
    meta.driverAdapterError.cause.constraint !== null &&
    "fields" in meta.driverAdapterError.cause.constraint &&
    Array.isArray(meta.driverAdapterError.cause.constraint.fields)
  ) {
    targetFields.push(
      ...meta.driverAdapterError.cause.constraint.fields.filter((f): f is string => typeof f === "string"),
    );
  }

  if (targetFields.length === 0) return true;
  return targetFields.some((f) => f.toLowerCase().includes("email"));
}

/** Creates the user and their first workspace atomically. */
export async function registerUser(input: RegisterInput) {
  const db = getDb();
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();

  const existing = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) throw new EmailTakenError();

  const passwordHash = await hashPassword(input.password);

  try {
    return await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email, name, passwordHash },
        select: { id: true },
      });
      const organization = await createOrganizationWithOwner(tx, user.id, `${name}'s workspace`);
      return { userId: user.id, organizationId: organization.id };
    });
  } catch (err) {
    // Lost a race with a concurrent signup using the same email.
    if (isEmailUniqueViolation(err)) {
      throw new EmailTakenError();
    }
    throw err;
  }
}
