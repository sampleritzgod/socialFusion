import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getServerEnv } from "@/config/env";
import {
  DatabaseConfigError,
  normalizeDatabaseUrl,
  resolveMigrationDatabaseUrl,
  resolveRuntimeDatabaseUrl,
} from "@/lib/db-config";

export {
  DatabaseConfigError,
  normalizeDatabaseUrl,
  resolveMigrationDatabaseUrl,
  resolveRuntimeDatabaseUrl,
};

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * Prefer the pooled connection for application traffic while retaining the
 * fallback URL for direct caller compatibility and local unit tests.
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
      connectionString: normalizeDatabaseUrl(env.RUNTIME_DATABASE_URL),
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
