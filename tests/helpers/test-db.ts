import { existsSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

function ensureEnvLoaded() {
  if (!process.env.DATABASE_URL && existsSync(".env")) {
    process.loadEnvFile(".env");
  }
}

export function resolveTestDatabaseUrl(): string {
  ensureEnvLoaded();

  let rawUrl = process.env.TEST_DATABASE_URL;
  if (!rawUrl) {
    const base = process.env.DATABASE_URL;
    if (!base) {
      throw new Error("TEST_DATABASE_URL or DATABASE_URL must be set to run integration tests.");
    }
    const derived = new URL(base);
    derived.pathname = "/socialfusion_test";
    rawUrl = derived.toString();
  }

  assertSafeTestDatabaseUrl(rawUrl);
  return rawUrl;
}

export function assertSafeTestDatabaseUrl(rawUrl: string): void {
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase();
  const dbName = parsed.pathname.replace(/^\//, "");

  if (host !== "localhost" && host !== "127.0.0.1") {
    throw new Error(`Refusing to run integration tests against non-local host: ${host}`);
  }
  if (!dbName.endsWith("_test")) {
    throw new Error(`Refusing to run integration tests against non-test database: ${dbName}`);
  }
}

export function getTestDb(): PrismaClient {
  const connectionString = resolveTestDatabaseUrl();
  const adapter = new PrismaPg({ connectionString });
  return new PrismaClient({ adapter });
}

/** Deletes all rows in FK-safe order from the verified local *_test database only. */
export async function cleanTestDb(db: PrismaClient): Promise<void> {
  // Re-verify before every destructive cleanup.
  assertSafeTestDatabaseUrl(resolveTestDatabaseUrl());
  await db.analyticsSnapshot.deleteMany();
  await db.aiUsageLog.deleteMany();
  await db.aiDailyQuota.deleteMany();
  await db.brandVoice.deleteMany();
  await db.approval.deleteMany();
  await db.publishIdempotencyRecord.deleteMany();
  await db.publishAttempt.deleteMany();
  await db.postTarget.deleteMany();
  await db.media.deleteMany();
  await db.post.deleteMany();
  await db.socialAccount.deleteMany();
  await db.oAuthState.deleteMany();
  await db.authAccount.deleteMany();
  await db.organizationMember.deleteMany();
  await db.organization.deleteMany();
  await db.user.deleteMany();
}
