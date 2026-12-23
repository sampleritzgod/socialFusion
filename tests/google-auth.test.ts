import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { cleanTestDb, getTestDb } from "./helpers/test-db";
import {
  createGoogleLinkToken,
  getUserAuthMethods,
  resolveGoogleSignIn,
  verifyGoogleLinkToken,
} from "@/services/auth/google-account";
import { hashPassword, verifyPassword } from "@/services/auth/password";

let testDb: PrismaClient;
const SIGNING_SECRET = "test-auth-secret-minimum-32-characters-long";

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

describe("Google link HMAC token", () => {
  it("verifies a valid signed token and rejects tampering or wrong secrets", () => {
    const token = createGoogleLinkToken("user_123", SIGNING_SECRET);
    expect(verifyGoogleLinkToken(token, SIGNING_SECRET)).toBe("user_123");
    expect(verifyGoogleLinkToken(token, "wrong-secret-minimum-32-characters")).toBeNull();
    expect(verifyGoogleLinkToken(`${token}x`, SIGNING_SECRET)).toBeNull();
    expect(verifyGoogleLinkToken(undefined, SIGNING_SECRET)).toBeNull();
  });
});

describe("resolveGoogleSignIn (real PostgreSQL socialfusion_test)", () => {
  it("onboards a brand-new Google user with persistent DB User ID and initial OWNER workspace", async () => {
    const googleSub = "google-sub-1122334455";
    const result = await resolveGoogleSignIn(testDb, {
      providerAccountId: googleSub,
      email: "  New.Google@Example.COM ",
      emailVerified: true,
      name: "Ada Google",
      image: "https://lh3.googleusercontent.com/avatar",
    });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.isNewUser).toBe(true);
    expect(result.userId).not.toBe(googleSub);

    const dbUser = await testDb.user.findUniqueOrThrow({
      where: { id: result.userId },
      include: { authAccounts: true, memberships: true },
    });
    expect(dbUser.email).toBe("new.google@example.com");
    expect(dbUser.passwordHash).toBeNull();
    expect(dbUser.authAccounts).toHaveLength(1);
    expect(dbUser.authAccounts[0].provider).toBe("google");
    expect(dbUser.authAccounts[0].providerAccountId).toBe(googleSub);
    expect(dbUser.memberships).toHaveLength(1);
    expect(dbUser.memberships[0].role).toBe("OWNER");

    // Returning sign-in resolves to the exact same persistent DB User ID
    const returning = await resolveGoogleSignIn(testDb, {
      providerAccountId: googleSub,
      email: "new.google@example.com",
      emailVerified: true,
    });
    expect(returning).toEqual({
      status: "ok",
      userId: dbUser.id,
      linkedNow: false,
      isNewUser: false,
    });
  });

  it("rejects unverified Google email addresses", async () => {
    const res = await resolveGoogleSignIn(testDb, {
      providerAccountId: "google-sub-unverified",
      email: "unverified@example.com",
      emailVerified: false,
    });
    expect(res).toEqual({ status: "unverified_email" });
    expect(await testDb.user.count()).toBe(0);
  });

  it("NEVER auto-links an existing email/password user solely by matching email", async () => {
    const passwordHash = await hashPassword("ExistingStrongPass!1");
    const existing = await testDb.user.create({
      data: {
        email: "ada@example.com",
        name: "Ada Existing",
        passwordHash,
      },
    });

    const res = await resolveGoogleSignIn(testDb, {
      providerAccountId: "google-sub-ada",
      email: "ada@example.com",
      emailVerified: true,
      name: "Ada Google",
    });

    expect(res).toEqual({ status: "account_not_linked" });
    expect(await testDb.authAccount.count({ where: { userId: existing.id } })).toBe(0);
    expect((await testDb.user.findUniqueOrThrow({ where: { id: existing.id } })).passwordHash).toBe(
      passwordHash,
    );
  });

  it("allows explicit authenticated linking while preserving password and workspace memberships", async () => {
    const passwordHash = await hashPassword("KeepMyPassword!2026");
    const existing = await testDb.user.create({
      data: {
        email: "ada@example.com",
        name: "Ada Existing",
        passwordHash,
        memberships: {
          create: {
            role: "OWNER",
            organization: {
              create: { name: "Ada Studio", slug: "ada-studio-google-test" },
            },
          },
        },
      },
    });

    const linked = await resolveGoogleSignIn(testDb, {
      providerAccountId: "google-sub-explicit-link",
      email: "ada.personal@gmail.com",
      emailVerified: true,
      linkToUserId: existing.id,
    });
    expect(linked).toEqual({
      status: "ok",
      userId: existing.id,
      linkedNow: true,
      isNewUser: false,
    });

    // Password login still works and memberships are intact
    const reloaded = await testDb.user.findUniqueOrThrow({
      where: { id: existing.id },
      include: { memberships: true },
    });
    expect(await verifyPassword("KeepMyPassword!2026", reloaded.passwordHash!)).toBe(true);
    expect(reloaded.memberships).toHaveLength(1);

    const methods = await getUserAuthMethods(testDb, existing.id);
    expect(methods).toEqual({
      hasPassword: true,
      googleLinked: true,
      googleEmail: "ada.personal@gmail.com",
    });

    // Duplicate protection: another user cannot link the same Google sub
    const otherUser = await testDb.user.create({
      data: { email: "other@example.com", name: "Other", passwordHash: null },
    });
    const hijackAttempt = await resolveGoogleSignIn(testDb, {
      providerAccountId: "google-sub-explicit-link",
      email: "ada.personal@gmail.com",
      emailVerified: true,
      linkToUserId: otherUser.id,
    });
    expect(hijackAttempt).toEqual({ status: "already_linked_elsewhere" });
  });
});
