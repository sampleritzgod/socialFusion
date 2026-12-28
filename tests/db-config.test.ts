import { describe, expect, it } from "vitest";
import { parseServerEnv } from "@/config/env";
import { SocialAccountStatus } from "@/generated/prisma/enums";
import {
  DatabaseConfigError,
  isPooledDatabaseUrl,
  normalizeDatabaseUrl,
  resolveMigrationDatabaseUrl,
  resolvePrismaConfigDatasourceUrl,
  resolveRuntimeDatabaseUrl,
  validatePostgresUrl,
  VERCEL_PRISMA_ENV_KEYS,
} from "@/lib/db-config";
import { selectRuntimeDatabaseUrl } from "@/lib/db";
import { summarizeConnectedSocialAccounts } from "@/services/social-accounts/social-account-service";
import { assertSafeTestDatabaseUrl } from "./helpers/test-db";

const SECRET = "SUPER_SECRET_DB_PASS_98765";
const AUTH_SECRET = "test-auth-secret-at-least-16-chars";

const PRISMA_DIRECT = `postgresql://user:${SECRET}@db.prisma.io:5432/postgres?sslmode=require`;
const PRISMA_POOLED = `postgresql://user:${SECRET}@pooled.db.prisma.io:5432/postgres?sslmode=require`;
const PRISMA_ACCELERATE = `prisma+postgres://accelerate.prisma-data.net/?api_key=${SECRET}`;
const NEON_DIRECT = `postgresql://user:${SECRET}@ep-example.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`;
const NEON_POOLED = `postgresql://user:${SECRET}@ep-example-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`;
const LOCAL_DIRECT = `postgresql://user:${SECRET}@localhost:5432/socialfusion?schema=public`;

describe("normalizeDatabaseUrl", () => {
  it("rewrites prefer, require, and verify-ca to verify-full while preserving other query params", () => {
    for (const mode of ["prefer", "require", "verify-ca", "REQUIRE"]) {
      const normalized = normalizeDatabaseUrl(
        `postgresql://user:pass@ep-example.neon.tech/neondb?sslmode=${mode}&channel_binding=require`,
      );
      const parsed = new URL(normalized);
      expect(parsed.searchParams.get("sslmode")).toBe("verify-full");
      expect(parsed.searchParams.get("channel_binding")).toBe("require");
    }
  });

  it("preserves explicit verify-full, disable, uselibpqcompat, and local URLs without sslmode", () => {
    const verifyFull = "postgresql://user:pass@host/db?sslmode=verify-full&channel_binding=require";
    expect(normalizeDatabaseUrl(verifyFull)).toBe(verifyFull);

    const disabled = "postgresql://user:pass@localhost:5432/socialfusion?sslmode=disable";
    expect(normalizeDatabaseUrl(disabled)).toBe(disabled);

    const compat = "postgresql://user:pass@host/db?uselibpqcompat=true&sslmode=require";
    expect(normalizeDatabaseUrl(compat)).toBe(compat);

    const local = "postgresql://user:pass@localhost:5432/socialfusion_test?schema=public";
    expect(normalizeDatabaseUrl(local)).toBe(local);
  });

  it("returns invalid URLs unchanged", () => {
    expect(normalizeDatabaseUrl("not-a-valid-url")).toBe("not-a-valid-url");
  });
});

describe("isPooledDatabaseUrl", () => {
  it("identifies Prisma Postgres, Neon, and PgBouncer pooled URLs accurately", () => {
    expect(isPooledDatabaseUrl(PRISMA_POOLED)).toBe(true);
    expect(isPooledDatabaseUrl(NEON_POOLED)).toBe(true);
    expect(isPooledDatabaseUrl("postgresql://u:p@db.example.com:6543/app")).toBe(true);
    expect(isPooledDatabaseUrl("postgresql://u:p@db.example.com:5432/app?pgbouncer=true")).toBe(true);
    expect(isPooledDatabaseUrl(PRISMA_DIRECT)).toBe(false);
    expect(isPooledDatabaseUrl(NEON_DIRECT)).toBe(false);
    expect(isPooledDatabaseUrl(LOCAL_DIRECT)).toBe(false);
  });
});

describe("selectRuntimeDatabaseUrl", () => {
  it("prefers the pooled URL for serverless runtime traffic", () => {
    expect(selectRuntimeDatabaseUrl(PRISMA_DIRECT, PRISMA_POOLED)).toContain("@pooled.db.prisma.io");
  });

  it("falls back to the direct URL when no pooled URL is configured", () => {
    expect(selectRuntimeDatabaseUrl(PRISMA_DIRECT)).toBe(PRISMA_DIRECT);
    expect(selectRuntimeDatabaseUrl(PRISMA_DIRECT, "  ")).toBe(PRISMA_DIRECT);
  });
});

describe("resolveRuntimeDatabaseUrl (Vercel Prisma Postgres + local fallback)", () => {
  it("prefers SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED in Production, Preview, and local", () => {
    for (const vercelEnv of ["production", "preview", undefined]) {
      const resolved = resolveRuntimeDatabaseUrl({
        VERCEL_ENV: vercelEnv,
        [VERCEL_PRISMA_ENV_KEYS.pooled]: PRISMA_POOLED,
        [VERCEL_PRISMA_ENV_KEYS.direct]: PRISMA_DIRECT,
        [VERCEL_PRISMA_ENV_KEYS.accelerate]: PRISMA_ACCELERATE,
        DATABASE_URL: NEON_DIRECT,
        DATABASE_URL_POOLED: NEON_POOLED,
      });
      expect(resolved.url).toBe(PRISMA_POOLED);
      expect(resolved.source).toBe(VERCEL_PRISMA_ENV_KEYS.pooled);
    }
  });

  it("supports standard local variables when Vercel integration vars are absent", () => {
    expect(
      resolveRuntimeDatabaseUrl({ DATABASE_URL: NEON_DIRECT, DATABASE_URL_POOLED: NEON_POOLED }),
    ).toMatchObject({
      url: NEON_POOLED,
      source: "DATABASE_URL_POOLED",
      environment: "local",
    });

    expect(resolveRuntimeDatabaseUrl({ DATABASE_URL: LOCAL_DIRECT })).toMatchObject({
      url: LOCAL_DIRECT,
      source: "DATABASE_URL",
      environment: "local",
    });
  });

  it("fails closed when pooled runtime URL is missing in Production or Preview", () => {
    // Production with direct + Accelerate integration vars present, but no pooled var.
    expect(() =>
      resolveRuntimeDatabaseUrl({
        VERCEL_ENV: "production",
        [VERCEL_PRISMA_ENV_KEYS.direct]: PRISMA_DIRECT,
        [VERCEL_PRISMA_ENV_KEYS.accelerate]: PRISMA_ACCELERATE,
      }),
    ).toThrow(DatabaseConfigError);

    // Production with only generic direct DATABASE_URL (no pooled).
    expect(() =>
      resolveRuntimeDatabaseUrl({
        VERCEL_ENV: "production",
        DATABASE_URL: NEON_DIRECT,
      }),
    ).toThrow(DatabaseConfigError);

    // Preview MUST NOT fall back to generic DATABASE_URL / DATABASE_URL_POOLED / direct.
    expect(() =>
      resolveRuntimeDatabaseUrl({
        VERCEL_ENV: "preview",
        [VERCEL_PRISMA_ENV_KEYS.direct]: PRISMA_DIRECT,
        DATABASE_URL: NEON_DIRECT,
        DATABASE_URL_POOLED: NEON_POOLED,
      }),
    ).toThrow(/Preview runtime requires isolated SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED/);
  });

  it("rejects prisma+postgres:// Accelerate protocol and hides credentials in errors", () => {
    const cases: Array<() => unknown> = [
      () => validatePostgresUrl(PRISMA_ACCELERATE, VERCEL_PRISMA_ENV_KEYS.accelerate),
      () => validatePostgresUrl(`not-a-url://${SECRET}`, "DATABASE_URL"),
      () =>
        resolveRuntimeDatabaseUrl({
          [VERCEL_PRISMA_ENV_KEYS.accelerate]: PRISMA_ACCELERATE,
        }),
      () =>
        parseServerEnv({
          AUTH_SECRET,
          [VERCEL_PRISMA_ENV_KEYS.pooled]: PRISMA_ACCELERATE,
        }),
      () =>
        resolveMigrationDatabaseUrl({
          VERCEL_ENV: "production",
          [VERCEL_PRISMA_ENV_KEYS.direct]: PRISMA_POOLED,
        }),
      () =>
        resolveMigrationDatabaseUrl({
          DATABASE_URL: NEON_POOLED,
        }),
    ];

    for (const fn of cases) {
      let caught: unknown;
      try {
        fn();
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(DatabaseConfigError);
      expect((caught as Error).message).not.toContain(SECRET);
      expect((caught as Error).message).not.toContain("user:");
      expect((caught as Error).message).not.toContain("db.prisma.io");
      expect((caught as Error).message).not.toContain("neon.tech");
      expect((caught as Error).message).not.toContain("accelerate.prisma-data.net");
    }
  });

  it("validates parseServerEnv using Vercel integration pooled URL without requiring DATABASE_URL", () => {
    const env = parseServerEnv({
      AUTH_SECRET,
      [VERCEL_PRISMA_ENV_KEYS.pooled]: PRISMA_POOLED,
      [VERCEL_PRISMA_ENV_KEYS.direct]: PRISMA_DIRECT,
    });
    expect(env.RUNTIME_DATABASE_URL).toBe(PRISMA_POOLED);
  });
});

describe("resolveMigrationDatabaseUrl & resolvePrismaConfigDatasourceUrl", () => {
  it("uses direct Vercel integration URL in Production and Preview and falls back to POSTGRES_URL alias", () => {
    expect(
      resolveMigrationDatabaseUrl({
        VERCEL_ENV: "production",
        [VERCEL_PRISMA_ENV_KEYS.pooled]: PRISMA_POOLED,
        [VERCEL_PRISMA_ENV_KEYS.direct]: PRISMA_DIRECT,
        DATABASE_URL_UNPOOLED: NEON_DIRECT,
      }),
    ).toMatchObject({
      url: PRISMA_DIRECT,
      source: VERCEL_PRISMA_ENV_KEYS.direct,
      environment: "vercel-production",
    });

    expect(
      resolveMigrationDatabaseUrl({
        VERCEL_ENV: "preview",
        [VERCEL_PRISMA_ENV_KEYS.pooled]: PRISMA_POOLED,
        [VERCEL_PRISMA_ENV_KEYS.postgresAlias]: PRISMA_DIRECT,
      }),
    ).toMatchObject({
      url: PRISMA_DIRECT,
      source: VERCEL_PRISMA_ENV_KEYS.postgresAlias,
      environment: "vercel-preview",
    });
  });

  it("prefers DATABASE_URL_UNPOOLED locally and allows empty string when no DB vars exist", () => {
    expect(resolvePrismaConfigDatasourceUrl({})).toBe("");

    expect(
      resolveMigrationDatabaseUrl({
        DATABASE_URL: NEON_POOLED,
        DATABASE_URL_UNPOOLED: NEON_DIRECT,
      }),
    ).toMatchObject({
      url: NEON_DIRECT,
      source: "DATABASE_URL_UNPOOLED",
      environment: "local",
    });
  });

  it("never falls back from Preview to Production/unprefixed vars and never migrates via a pooler", () => {
    expect(() =>
      resolveMigrationDatabaseUrl({
        VERCEL_ENV: "preview",
        [VERCEL_PRISMA_ENV_KEYS.pooled]: PRISMA_POOLED,
        DATABASE_URL_UNPOOLED: NEON_DIRECT,
        DATABASE_URL: LOCAL_DIRECT,
      }),
    ).toThrow(/Preview migrations require an isolated direct connection/);

    expect(() =>
      resolveMigrationDatabaseUrl({
        VERCEL_ENV: "production",
        [VERCEL_PRISMA_ENV_KEYS.pooled]: PRISMA_POOLED,
      }),
    ).toThrow(DatabaseConfigError);

    expect(() =>
      resolveMigrationDatabaseUrl({
        VERCEL_ENV: "production",
        [VERCEL_PRISMA_ENV_KEYS.direct]: PRISMA_POOLED,
      }),
    ).toThrow(/pooled connection/);

    expect(() =>
      resolveMigrationDatabaseUrl({
        DATABASE_URL: NEON_POOLED,
      }),
    ).toThrow(/pooled connection/);
  });

  it("keeps integration tests strictly isolated from Prisma Postgres Production/Preview hosts", () => {
    expect(() => assertSafeTestDatabaseUrl(PRISMA_DIRECT)).toThrow(/non-local host/);
    expect(() => assertSafeTestDatabaseUrl(PRISMA_POOLED)).toThrow(/non-local host/);
    expect(() => assertSafeTestDatabaseUrl(LOCAL_DIRECT)).toThrow(/non-test database/);
  });
});

describe("summarizeConnectedSocialAccounts", () => {
  it("counts active verified, reauth-required, and disconnected accounts accurately", () => {
    const now = new Date();
    expect(
      summarizeConnectedSocialAccounts([
        { status: SocialAccountStatus.ACTIVE, lastVerifiedAt: now },
        { status: SocialAccountStatus.ACTIVE, lastVerifiedAt: null },
        { status: SocialAccountStatus.REAUTH_REQUIRED, lastVerifiedAt: now },
        { status: SocialAccountStatus.REVOKED, lastVerifiedAt: null },
        { status: SocialAccountStatus.DISABLED, lastVerifiedAt: now },
      ]),
    ).toEqual({
      connected: 1,
      reauthRequired: 1,
      disconnected: 2,
    });
  });

  it("returns zeros for an empty list", () => {
    expect(summarizeConnectedSocialAccounts([])).toEqual({
      connected: 0,
      reauthRequired: 0,
      disconnected: 0,
    });
  });
});
