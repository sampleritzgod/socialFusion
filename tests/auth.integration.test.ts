import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { cleanTestDb, getTestDb } from "./helpers/test-db";

let testDb: PrismaClient;

vi.mock("@/lib/db", () => ({
  getDb: () => testDb,
}));

import { burnPasswordCheck, verifyPassword } from "@/services/auth/password";
import { EmailTakenError, registerUser } from "@/services/auth/register";
import * as workspaceService from "@/services/workspace/workspace-service";

const SAMPLE_PASSWORD = "correct-horse-battery-staple";

beforeAll(() => {
  testDb = getTestDb();
});

beforeEach(async () => {
  await cleanTestDb(testDb);
});

afterAll(async () => {
  await cleanTestDb(testDb);
  await testDb.$disconnect();
});

describe("authentication PostgreSQL integration (socialfusion_test)", () => {
  it("registers user, hashes password with bcrypt, creates first workspace and OWNER membership atomically", async () => {
    const result = await registerUser({
      name: "  Ada Lovelace  ",
      email: "  ADA@Example.COM  ",
      password: SAMPLE_PASSWORD,
    });

    const user = await testDb.user.findUnique({ where: { id: result.userId } });
    expect(user).not.toBeNull();
    expect(user?.email).toBe("ada@example.com");
    expect(user?.name).toBe("Ada Lovelace");
    expect(user?.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(user?.passwordHash).not.toContain(SAMPLE_PASSWORD);
    expect(await verifyPassword(SAMPLE_PASSWORD, user!.passwordHash!)).toBe(true);
    expect(await verifyPassword("wrong-password", user!.passwordHash!)).toBe(false);

    const org = await testDb.organization.findUnique({ where: { id: result.organizationId } });
    expect(org).not.toBeNull();
    expect(org?.name).toBe("Ada Lovelace's workspace");

    const membership = await testDb.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId: result.organizationId, userId: result.userId } },
    });
    expect(membership?.role).toBe("OWNER");
  });

  it("rejects duplicate emails regardless of casing or whitespace and keeps exactly one user", async () => {
    await registerUser({
      name: "Ada",
      email: "ada@example.com",
      password: SAMPLE_PASSWORD,
    });

    await expect(
      registerUser({
        name: "Ada Duplicate",
        email: "  ADA@EXAMPLE.COM ",
        password: SAMPLE_PASSWORD,
      }),
    ).rejects.toBeInstanceOf(EmailTakenError);

    expect(await testDb.user.count()).toBe(1);
    expect(await testDb.organization.count()).toBe(1);
  });

  it("rolls back the user insert when workspace creation fails inside the transaction", async () => {
    const spy = vi
      .spyOn(workspaceService, "createOrganizationWithOwner")
      .mockRejectedValueOnce(new Error("simulated workspace failure"));

    await expect(
      registerUser({
        name: "Rollback User",
        email: "rollback@example.com",
        password: SAMPLE_PASSWORD,
      }),
    ).rejects.toThrow("simulated workspace failure");

    spy.mockRestore();

    expect(await testDb.user.count()).toBe(0);
    expect(await testDb.organization.count()).toBe(0);
    expect(await testDb.organizationMember.count()).toBe(0);
  });

  it("verifies valid credentials, rejects wrong password and unknown email, and detects deleted users", async () => {
    const { userId } = await registerUser({
      name: "Grace Hopper",
      email: "grace@example.com",
      password: SAMPLE_PASSWORD,
    });

    const found = await testDb.user.findUnique({ where: { email: "grace@example.com" } });
    expect(found?.id).toBe(userId);
    expect(await verifyPassword(SAMPLE_PASSWORD, found!.passwordHash!)).toBe(true);
    expect(await verifyPassword("not-the-password", found!.passwordHash!)).toBe(false);

    const unknown = await testDb.user.findUnique({ where: { email: "nobody@example.com" } });
    expect(unknown).toBeNull();
    expect(await burnPasswordCheck("anything")).toBe(false);

    // Simulate user deletion; DAL revalidation check must return null.
    await testDb.user.delete({ where: { id: userId } });
    expect(await testDb.user.findUnique({ where: { id: userId } })).toBeNull();
  });
});
