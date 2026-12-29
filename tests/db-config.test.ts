import { describe, expect, it } from "vitest";
import { parseServerEnv } from "@/config/env";
import { SocialAccountStatus } from "@/generated/prisma/enums";
import {
  classifyDatabaseEndpoint,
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
const PRISMA_DIRECT_SHORT = `postgres://user:${SECRET}@db.prisma.io:5432/postgres?sslmode=require`;
const PRISMA_POOLED = `postgresql://user:${SECRET}@pooled.db.prisma.io:5432/postgres?sslmode=require`;
const PRISMA_POOLED_SHORT = `postgres://user:${SECRET}@pooled.db.prisma.io:5432/postgres?sslmode=require`;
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

  it("strips a matching outer pair of quotes before normalizing", () => {
    const normalized = normalizeDatabaseUrl(`"${PRISMA_DIRECT_SHORT}"`);
    const parsed = new URL(normalized);
    expect(parsed.protocol).toBe("postgres:");
    expect(parsed.hostname).toBe("db.prisma.io");
    expect(parsed.searchParams.get("sslmode")).toBe("verify-full");
  });
});

describe("validatePostgresUrl", () => {
  it("accepts both postgres:// and postgresql:// schemes for direct and pooled URLs", () => {
    expect(validatePostgresUrl(PRISMA_DIRECT_SHORT, VERCEL_PRISMA_ENV_KEYS.direct)).toBe(
      PRISMA_DIRECT_SHORT,
    );
    expect(validatePostgresUrl(PRISMA_DIRECT, VERCEL_PRISMA_ENV_KEYS.direct)).toBe(PRISMA_DIRECT);
    expect(validatePostgresUrl(PRISMA_POOLED_SHORT, VERCEL_PRISMA_ENV_KEYS.pooled)).toBe(
      PRISMA_POOLED_SHORT,
    );
    expect(validatePostgresUrl(PRISMA_POOLED, VERCEL_PRISMA_ENV_KEYS.pooled)).toBe(PRISMA_POOLED);
  });

  it("accepts values wrapped in matching single or double quotes", () => {
    expect(validatePostgresUrl(`"${PRISMA_DIRECT_SHORT}"`, VERCEL_PRISMA_ENV_KEYS.direct)).toBe(
      PRISMA_DIRECT_SHORT,
    );
    expect(validatePostgresUrl(`'${PRISMA_POOLED_SHORT}'`, VERCEL_PRISMA_ENV_KEYS.pooled)).toBe(
      PRISMA_POOLED_SHORT,
    );
    expect(
      validatePostgresUrl(`  "${PRISMA_DIRECT}"  `, VERCEL_PRISMA_ENV_KEYS.direct),
    ).toBe(PRISMA_DIRECT);
  });

  it("rejects malformed URLs, unbalanced quotes, non-Postgres protocols, and missing hosts without leaking secrets", () => {
    const invalidInputs = [
      `postgres:///postgres?password=${SECRET}`,
      `postgresql://user:${SECRET}@db.prisma.io:notaport/postgres`,
      `"${PRISMA_DIRECT_SHORT}`,
      `${PRISMA_DIRECT_SHORT}'`,
      `http://user:${SECRET}@db.prisma.io:5432/postgres`,
      `mysql://user:${SECRET}@db.prisma.io:3306/app`,
      `not-a-url://${SECRET}`,
      `totally-invalid-${SECRET}`,
    ];

    for (const input of invalidInputs) {
      let caught: unknown;
      try {
        validatePostgresUrl(input, VERCEL_PRISMA_ENV_KEYS.direct);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(DatabaseConfigError);
      const message = (caught as Error).message;
      expect(message).toContain(VERCEL_PRISMA_ENV_KEYS.direct);
      expect(message).not.toContain(SECRET);
      expect(message).not.toContain("user:");
      expect(message).not.toContain("db.prisma.io");
    }
  });
});

describe("isPooledDatabaseUrl & classifyDatabaseEndpoint", () => {
  it("identifies Prisma Postgres, Neon, and PgBouncer pooled URLs accurately for both schemes", () => {
    expect(isPooledDatabaseUrl(PRISMA_POOLED)).toBe(true);
    expect(isPooledDatabaseUrl(PRISMA_POOLED_SHORT)).toBe(true);
    expect(isPooledDatabaseUrl(`"${PRISMA_POOLED_SHORT}"`)).toBe(true);
    expect(isPooledDatabaseUrl(NEON_POOLED)).toBe(true);
    expect(isPooledDatabaseUrl("postgres://u:p@pooler.example.com:5432/app")).toBe(true);
    expect(isPooledDatabaseUrl("postgresql://u:p@db.pooler.example.com:5432/app")).toBe(true);
    expect(isPooledDatabaseUrl("postgresql://u:p@db.example.com:6543/app")).toBe(true);
    expect(isPooledDatabaseUrl("postgresql://u:p@db.example.com:5432/app?pgbouncer=true")).toBe(true);
    expect(isPooledDatabaseUrl("postgres://u:p@db.example.com:5432/app?pool_mode=transaction")).toBe(
      true,
    );
    expect(isPooledDatabaseUrl("postgres://u:p@db.example.com:5432/app?pool_mode=statement")).toBe(
      true,
    );

    expect(isPooledDatabaseUrl(PRISMA_DIRECT)).toBe(false);
    expect(isPooledDatabaseUrl(PRISMA_DIRECT_SHORT)).toBe(false);
    expect(isPooledDatabaseUrl(`'${PRISMA_DIRECT_SHORT}'`)).toBe(false);
    expect(isPooledDatabaseUrl(NEON_DIRECT)).toBe(false);
    expect(isPooledDatabaseUrl(LOCAL_DIRECT)).toBe(false);

    expect(classifyDatabaseEndpoint(PRISMA_POOLED_SHORT)).toBe("pooled");
    expect(classifyDatabaseEndpoint(PRISMA_DIRECT_SHORT)).toBe("direct");
    expect(classifyDatabaseEndpoint(NEON_POOLED)).toBe("pooled");
    expect(classifyDatabaseEndpoint(LOCAL_DIRECT)).toBe("direct");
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
  it("prefers explicit DATABASE_URL_POOLED override in Production and falls back when absent, while keeping Preview isolated", () => {
    // Production prefers explicit DATABASE_URL_POOLED over integration-managed var.
    expect(
      resolveRuntimeDatabaseUrl({
        VERCEL_ENV: "production",
        DATABASE_URL_POOLED: `"${PRISMA_POOLED_SHORT}"`,
        [VERCEL_PRISMA_ENV_KEYS.pooled]: NEON_POOLED,
        [VERCEL_PRISMA_ENV_KEYS.direct]: PRISMA_DIRECT,
        [VERCEL_PRISMA_ENV_KEYS.accelerate]: PRISMA_ACCELERATE,
        DATABASE_URL: NEON_DIRECT,
      }),
    ).toEqual({
      url: PRISMA_POOLED_SHORT,
      source: "DATABASE_URL_POOLED",
      environment: "vercel-production",
    });

    // parseServerEnv exposes the Production override as RUNTIME_DATABASE_URL.
    const parsedProdEnv = parseServerEnv({
      AUTH_SECRET,
      VERCEL_ENV: "production",
      DATABASE_URL_POOLED: NEON_POOLED,
      [VERCEL_PRISMA_ENV_KEYS.pooled]: PRISMA_POOLED,
    });
    expect(parsedProdEnv.RUNTIME_DATABASE_URL).toBe(NEON_POOLED);

    // Production falls back to integration-managed pooled var when override is absent or blank.
    for (const override of [undefined, "", "   "]) {
      expect(
        resolveRuntimeDatabaseUrl({
          VERCEL_ENV: "production",
          DATABASE_URL_POOLED: override,
          [VERCEL_PRISMA_ENV_KEYS.pooled]: PRISMA_POOLED,
        }),
      ).toEqual({
        url: PRISMA_POOLED,
        source: VERCEL_PRISMA_ENV_KEYS.pooled,
        environment: "vercel-production",
      });
    }

    // Preview strictly ignores DATABASE_URL_POOLED and uses only its isolated integration var.
    expect(
      resolveRuntimeDatabaseUrl({
        VERCEL_ENV: "preview",
        [VERCEL_PRISMA_ENV_KEYS.pooled]: PRISMA_POOLED,
        DATABASE_URL_POOLED: NEON_POOLED,
        DATABASE_URL: NEON_DIRECT,
      }),
    ).toEqual({
      url: PRISMA_POOLED,
      source: VERCEL_PRISMA_ENV_KEYS.pooled,
      environment: "vercel-preview",
    });

    // Local keeps preferring SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED when present.
    expect(
      resolveRuntimeDatabaseUrl({
        [VERCEL_PRISMA_ENV_KEYS.pooled]: PRISMA_POOLED,
        [VERCEL_PRISMA_ENV_KEYS.direct]: PRISMA_DIRECT,
        DATABASE_URL_POOLED: NEON_POOLED,
        DATABASE_URL: NEON_DIRECT,
      }),
    ).toEqual({
      url: PRISMA_POOLED,
      source: VERCEL_PRISMA_ENV_KEYS.pooled,
      environment: "local",
    });
  });

  it("fails closed when an explicit Production DATABASE_URL_POOLED override is invalid (no silent fallback)", () => {
    const invalidOverrides = [
      PRISMA_DIRECT,
      PRISMA_DIRECT_SHORT,
      PRISMA_ACCELERATE,
      `not-a-valid-url-${SECRET}`,
    ];

    for (const badUrl of invalidOverrides) {
      let caught: unknown;
      try {
        resolveRuntimeDatabaseUrl({
          VERCEL_ENV: "production",
          DATABASE_URL_POOLED: badUrl,
          [VERCEL_PRISMA_ENV_KEYS.pooled]: PRISMA_POOLED,
        });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(DatabaseConfigError);
      const message = (caught as Error).message;
      expect(message).toContain("DATABASE_URL_POOLED");
      expect(message).not.toContain(SECRET);
      expect(message).not.toContain("db.prisma.io");
      expect(message).not.toContain("accelerate.prisma-data.net");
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

  it("rejects direct endpoints in pooled runtime vars and refuses direct Vercel fallback locally", () => {
    expect(() =>
      resolveRuntimeDatabaseUrl({
        VERCEL_ENV: "production",
        [VERCEL_PRISMA_ENV_KEYS.pooled]: PRISMA_DIRECT_SHORT,
      }),
    ).toThrow(/pooled PostgreSQL connection/);

    expect(() =>
      resolveRuntimeDatabaseUrl({
        VERCEL_ENV: "preview",
        [VERCEL_PRISMA_ENV_KEYS.pooled]: PRISMA_DIRECT,
      }),
    ).toThrow(/pooled PostgreSQL connection/);

    expect(() =>
      resolveRuntimeDatabaseUrl({
        DATABASE_URL_POOLED: NEON_DIRECT,
      }),
    ).toThrow(/pooled PostgreSQL connection/);

    expect(() =>
      resolveRuntimeDatabaseUrl({
        [VERCEL_PRISMA_ENV_KEYS.direct]: PRISMA_DIRECT_SHORT,
      }),
    ).toThrow(/Refusing to fall back to a direct or Accelerate connection/);
  });

  it("supports postgres:// pooled runtime URLs in Production, Preview, and local", () => {
    for (const vercelEnv of ["production", "preview", undefined]) {
      const resolved = resolveRuntimeDatabaseUrl({
        VERCEL_ENV: vercelEnv,
        [VERCEL_PRISMA_ENV_KEYS.pooled]: `"${PRISMA_POOLED_SHORT}"`,
      });
      expect(resolved.url).toBe(PRISMA_POOLED_SHORT);
      expect(resolved.source).toBe(VERCEL_PRISMA_ENV_KEYS.pooled);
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
  it("prefers explicit DATABASE_URL_UNPOOLED override in Production and falls back when absent, while keeping Preview isolated", () => {
    // Production prefers explicit DATABASE_URL_UNPOOLED over integration-managed direct vars.
    expect(
      resolveMigrationDatabaseUrl({
        VERCEL_ENV: "production",
        DATABASE_URL_UNPOOLED: `'${PRISMA_DIRECT_SHORT}'`,
        [VERCEL_PRISMA_ENV_KEYS.pooled]: PRISMA_POOLED,
        [VERCEL_PRISMA_ENV_KEYS.direct]: NEON_DIRECT,
        [VERCEL_PRISMA_ENV_KEYS.postgresAlias]: LOCAL_DIRECT,
      }),
    ).toEqual({
      url: PRISMA_DIRECT_SHORT,
      source: "DATABASE_URL_UNPOOLED",
      environment: "vercel-production",
    });

    // Production falls back to SOCIALFUSION_PRODUCTION_DATABASE_URL when override is absent or blank.
    for (const override of [undefined, "", "   "]) {
      expect(
        resolveMigrationDatabaseUrl({
          VERCEL_ENV: "production",
          DATABASE_URL_UNPOOLED: override,
          [VERCEL_PRISMA_ENV_KEYS.direct]: PRISMA_DIRECT,
          [VERCEL_PRISMA_ENV_KEYS.postgresAlias]: NEON_DIRECT,
        }),
      ).toEqual({
        url: PRISMA_DIRECT,
        source: VERCEL_PRISMA_ENV_KEYS.direct,
        environment: "vercel-production",
      });
    }

    // Production falls back to SOCIALFUSION_PRODUCTION_POSTGRES_URL alias when both override and primary are absent.
    expect(
      resolveMigrationDatabaseUrl({
        VERCEL_ENV: "production",
        [VERCEL_PRISMA_ENV_KEYS.postgresAlias]: PRISMA_DIRECT_SHORT,
      }),
    ).toEqual({
      url: PRISMA_DIRECT_SHORT,
      source: VERCEL_PRISMA_ENV_KEYS.postgresAlias,
      environment: "vercel-production",
    });

    // Preview strictly ignores DATABASE_URL_UNPOOLED and uses only its isolated integration var.
    expect(
      resolveMigrationDatabaseUrl({
        VERCEL_ENV: "preview",
        [VERCEL_PRISMA_ENV_KEYS.pooled]: PRISMA_POOLED,
        [VERCEL_PRISMA_ENV_KEYS.direct]: PRISMA_DIRECT,
        DATABASE_URL_UNPOOLED: NEON_DIRECT,
        DATABASE_URL: LOCAL_DIRECT,
      }),
    ).toEqual({
      url: PRISMA_DIRECT,
      source: VERCEL_PRISMA_ENV_KEYS.direct,
      environment: "vercel-preview",
    });

    expect(
      resolveMigrationDatabaseUrl({
        VERCEL_ENV: "preview",
        [VERCEL_PRISMA_ENV_KEYS.pooled]: PRISMA_POOLED,
        [VERCEL_PRISMA_ENV_KEYS.postgresAlias]: PRISMA_DIRECT,
        DATABASE_URL_UNPOOLED: NEON_DIRECT,
      }),
    ).toEqual({
      url: PRISMA_DIRECT,
      source: VERCEL_PRISMA_ENV_KEYS.postgresAlias,
      environment: "vercel-preview",
    });
  });

  it("fails closed when an explicit Production DATABASE_URL_UNPOOLED override is pooled, Accelerate, or malformed", () => {
    const invalidOverrides = [
      PRISMA_POOLED,
      PRISMA_POOLED_SHORT,
      `postgres://user:${SECRET}@db.example.com:6543/postgres`,
      `postgres://user:${SECRET}@db.example.com:5432/postgres?pgbouncer=true`,
      `postgres://user:${SECRET}@db.example.com:5432/postgres?pool_mode=transaction`,
      PRISMA_ACCELERATE,
      `not-a-valid-url-${SECRET}`,
    ];

    for (const badUrl of invalidOverrides) {
      let caught: unknown;
      try {
        resolveMigrationDatabaseUrl({
          VERCEL_ENV: "production",
          DATABASE_URL_UNPOOLED: badUrl,
          [VERCEL_PRISMA_ENV_KEYS.direct]: PRISMA_DIRECT,
        });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(DatabaseConfigError);
      const message = (caught as Error).message;
      expect(message).toContain("DATABASE_URL_UNPOOLED");
      expect(message).not.toContain(SECRET);
      expect(message).not.toContain("db.prisma.io");
      expect(message).not.toContain("accelerate.prisma-data.net");
    }
  });

  it("prefers explicit SOCIALFUSION_PRODUCTION_DATABASE_URL over local DATABASE_URL_UNPOOLED, and falls back to DATABASE_URL_UNPOOLED", () => {
    expect(resolvePrismaConfigDatasourceUrl({})).toBe("");

    expect(
      resolveMigrationDatabaseUrl({
        [VERCEL_PRISMA_ENV_KEYS.direct]: PRISMA_DIRECT_SHORT,
        DATABASE_URL_UNPOOLED: NEON_DIRECT,
      }),
    ).toMatchObject({
      url: PRISMA_DIRECT_SHORT,
      source: VERCEL_PRISMA_ENV_KEYS.direct,
      environment: "local",
    });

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

  it("never falls back from Preview to Production/unprefixed vars and rejects pooled or Accelerate migration URLs", () => {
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
        VERCEL_ENV: "production",
        [VERCEL_PRISMA_ENV_KEYS.direct]: PRISMA_POOLED_SHORT,
      }),
    ).toThrow(/pooled connection/);

    expect(() =>
      resolveMigrationDatabaseUrl({
        [VERCEL_PRISMA_ENV_KEYS.direct]: "postgres://u:p@db.example.com:6543/app",
      }),
    ).toThrow(/pooled connection/);

    expect(() =>
      resolveMigrationDatabaseUrl({
        [VERCEL_PRISMA_ENV_KEYS.direct]: "postgres://u:p@db.example.com:5432/app?pgbouncer=true",
      }),
    ).toThrow(/pooled connection/);

    expect(() =>
      resolveMigrationDatabaseUrl({
        [VERCEL_PRISMA_ENV_KEYS.direct]: "postgres://u:p@db.example.com:5432/app?pool_mode=transaction",
      }),
    ).toThrow(/pooled connection/);

    expect(() =>
      resolveMigrationDatabaseUrl({
        [VERCEL_PRISMA_ENV_KEYS.direct]: PRISMA_ACCELERATE,
      }),
    ).toThrow(/prisma\+postgres:\/\//);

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
