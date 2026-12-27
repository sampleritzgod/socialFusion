import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getServerEnv } from "@/config/env";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

const LEGACY_VERIFY_FULL_SSL_MODES = new Set(["prefer", "require", "verify-ca"]);

/**
 * Rewrites ambiguous `pg-connection-string` SSL modes (`prefer`, `require`,
 * `verify-ca`) to explicit `verify-full` unless `uselibpqcompat` is set.
 * Preserves the exact current TLS verification guarantee while eliminating
 * the Node SECURITY WARNING emitted by pg v8 on stderr.
 */
export function normalizeDatabaseUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.searchParams.has("uselibpqcompat")) {
      const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();
      if (sslMode && LEGACY_VERIFY_FULL_SSL_MODES.has(sslMode)) {
        parsed.searchParams.set("sslmode", "verify-full");
        return parsed.toString();
      }
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

/**
 * Vercel's Prisma Postgres integration supplies a direct DATABASE_URL for
 * Prisma CLI migrations and DATABASE_URL_POOLED for serverless application
 * traffic. Prefer the pooler at runtime, while retaining local/older setups.
 */
export function selectRuntimeDatabaseUrl(
  directUrl: string,
  pooledUrl?: string | null,
): string {
  return pooledUrl?.trim() || directUrl;
}

function createClient() {
  const env = getServerEnv();
  const adapter = new PrismaPg(
    {
      connectionString: normalizeDatabaseUrl(
        selectRuntimeDatabaseUrl(env.DATABASE_URL, env.DATABASE_URL_POOLED),
      ),
      max: 10,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 15_000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
    },
    {
      onPoolError(err) {
        const code =
          typeof err === "object" && err !== null && "code" in err
            ? String((err as { code?: unknown }).code)
            : undefined;
        console.error("PostgreSQL pool error", {
          name: err instanceof Error ? err.name : "UnknownError",
          code,
        });
      },
    },
  );
  return new PrismaClient({ adapter });
}

/** Lazily created singleton (survives Next.js dev hot reloads). */
export function getDb(): PrismaClient {
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = createClient();
  }
  return globalForPrisma.prisma;
}
