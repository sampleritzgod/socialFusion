/**
 * Pure PostgreSQL connection resolver shared by runtime (`src/lib/db.ts`),
 * environment validation (`src/config/env.ts`), and Prisma CLI (`prisma.config.ts`).
 *
 * Intentionally free of `server-only`, Next.js, and Prisma imports so it can run
 * identically inside Next.js, Vitest, and the Prisma 7 CLI.
 *
 * Security invariant: error messages MUST ONLY reference environment variable
 * names and deployment mode — NEVER raw URLs, credentials, or query parameters.
 */

export const VERCEL_PRISMA_ENV_KEYS = {
  pooled: "SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED",
  direct: "SOCIALFUSION_PRODUCTION_DATABASE_URL",
  postgresAlias: "SOCIALFUSION_PRODUCTION_POSTGRES_URL",
  accelerate: "SOCIALFUSION_PRODUCTION_PRISMA_DATABASE_URL",
} as const;

export const STANDARD_DB_ENV_KEYS = {
  url: "DATABASE_URL",
  pooled: "DATABASE_URL_POOLED",
  unpooled: "DATABASE_URL_UNPOOLED",
} as const;

export type DeploymentEnvironment = "vercel-production" | "vercel-preview" | "local";

export type DatabaseEndpointKind = "pooled" | "direct";

export type ResolvedDatabaseUrl = {
  url: string;
  source: string;
  environment: DeploymentEnvironment;
};

type EnvRecord = Readonly<Record<string, string | undefined>>;

const LEGACY_VERIFY_FULL_SSL_MODES = new Set(["prefer", "require", "verify-ca"]);
const ALLOWED_PROTOCOLS = new Set(["postgres:", "postgresql:"]);
const POOLED_MODES = new Set(["transaction", "statement"]);

export class DatabaseConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DatabaseConfigError";
  }
}

/**
 * Trims surrounding whitespace and strips one matching outer pair of single or
 * double quotes (common in dotenv files and shell exports). Unbalanced quotes
 * are intentionally left intact so URL parsing rejects them.
 */
function stripSurroundingQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function nonEmpty(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const cleaned = stripSurroundingQuotes(value);
  return cleaned.length > 0 ? cleaned : undefined;
}

function hasAnyVercelIntegrationVar(env: EnvRecord): boolean {
  return Boolean(
    nonEmpty(env[VERCEL_PRISMA_ENV_KEYS.pooled]) ||
      nonEmpty(env[VERCEL_PRISMA_ENV_KEYS.direct]) ||
      nonEmpty(env[VERCEL_PRISMA_ENV_KEYS.postgresAlias]) ||
      nonEmpty(env[VERCEL_PRISMA_ENV_KEYS.accelerate]),
  );
}

function hasAnyDatabaseEnvVar(env: EnvRecord): boolean {
  return (
    hasAnyVercelIntegrationVar(env) ||
    Boolean(
      nonEmpty(env[STANDARD_DB_ENV_KEYS.url]) ||
        nonEmpty(env[STANDARD_DB_ENV_KEYS.pooled]) ||
        nonEmpty(env[STANDARD_DB_ENV_KEYS.unpooled]),
    )
  );
}

export function detectDeploymentEnvironment(env: EnvRecord = process.env): DeploymentEnvironment {
  const vercelEnv = nonEmpty(env.VERCEL_ENV)?.toLowerCase();
  if (vercelEnv === "production") return "vercel-production";
  if (vercelEnv === "preview") return "vercel-preview";
  return "local";
}

/**
 * Rewrites ambiguous `pg-connection-string` SSL modes (`prefer`, `require`,
 * `verify-ca`) to explicit `verify-full` unless `uselibpqcompat` is set.
 * Preserves the exact current TLS verification guarantee while eliminating
 * the Node SECURITY WARNING emitted by pg v8 on stderr.
 */
export function normalizeDatabaseUrl(rawUrl: string): string {
  const cleaned = stripSurroundingQuotes(rawUrl);
  try {
    const parsed = new URL(cleaned);
    if (!parsed.searchParams.has("uselibpqcompat")) {
      const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();
      if (sslMode && LEGACY_VERIFY_FULL_SSL_MODES.has(sslMode)) {
        parsed.searchParams.set("sslmode", "verify-full");
        return parsed.toString();
      }
    }
    return cleaned;
  } catch {
    return rawUrl;
  }
}

/**
 * Detects known managed PostgreSQL pooler endpoints so migrations never run
 * silently through a transaction/connection pooler and runtime traffic uses
 * pooled endpoints when required.
 */
export function isPooledDatabaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(stripSurroundingQuotes(rawUrl));
    const hostname = parsed.hostname.toLowerCase();
    if (hostname === "pooled.db.prisma.io") return true;
    if (hostname.startsWith("pooled.")) return true;
    if (hostname.startsWith("pooler.")) return true;
    if (hostname.includes("-pooler.")) return true;
    if (hostname.includes(".pooler.")) return true;
    if (parsed.port === "6543") return true;
    if (parsed.searchParams.get("pgbouncer")?.toLowerCase() === "true") return true;
    const poolMode = parsed.searchParams.get("pool_mode")?.toLowerCase();
    if (poolMode && POOLED_MODES.has(poolMode)) return true;
    return false;
  } catch {
    return false;
  }
}

/** Classifies a PostgreSQL connection URL as `"pooled"` or `"direct"`. */
export function classifyDatabaseEndpoint(rawUrl: string): DatabaseEndpointKind {
  return isPooledDatabaseUrl(rawUrl) ? "pooled" : "direct";
}

/**
 * Validates that an env variable holds a PostgreSQL URL (`postgres://` or
 * `postgresql://`) rather than `prisma+postgres://` or malformed text.
 * Strips a single matching outer quote pair before parsing.
 * Never includes the raw value, credentials, or hostname in error messages.
 */
export function validatePostgresUrl(rawUrl: string, varName: string): string {
  const cleaned = stripSurroundingQuotes(rawUrl);
  if (
    cleaned.startsWith('"') ||
    cleaned.startsWith("'") ||
    cleaned.endsWith('"') ||
    cleaned.endsWith("'")
  ) {
    throw new DatabaseConfigError(`${varName} is not a valid PostgreSQL connection URL.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new DatabaseConfigError(`${varName} is not a valid PostgreSQL connection URL.`);
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol === "prisma+postgres:") {
    throw new DatabaseConfigError(
      `${varName} uses the prisma+postgres:// Accelerate protocol, which is not supported by @prisma/adapter-pg or direct Prisma CLI migrations.`,
    );
  }
  if (!ALLOWED_PROTOCOLS.has(protocol)) {
    throw new DatabaseConfigError(
      `${varName} must use the postgres:// or postgresql:// protocol.`,
    );
  }
  if (!parsed.hostname) {
    throw new DatabaseConfigError(`${varName} is missing a database hostname.`);
  }
  return cleaned;
}

function assertPooledRuntimeUrl(rawUrl: string, varName: string): string {
  const validated = validatePostgresUrl(rawUrl, varName);
  if (!isPooledDatabaseUrl(validated)) {
    throw new DatabaseConfigError(
      `${varName} must point to a pooled PostgreSQL connection for runtime traffic.`,
    );
  }
  return validated;
}

function assertDirectMigrationUrl(rawUrl: string, varName: string): string {
  const validated = validatePostgresUrl(rawUrl, varName);
  if (isPooledDatabaseUrl(validated)) {
    throw new DatabaseConfigError(
      `${varName} points to a pooled connection and cannot be used for Prisma migrations. Provide a direct PostgreSQL URL.`,
    );
  }
  return validated;
}

/**
 * Resolves the PostgreSQL connection used for application runtime traffic.
 *
 * Isolation rules:
 * - Vercel Preview: ONLY accepts a pooled `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED`.
 *   Never falls back to unprefixed/Production variables or direct connections.
 * - Vercel Production: prefers an explicitly configured pooled
 *   `DATABASE_URL_POOLED` override, validated as pooled (never silently falls
 *   back if invalid). Only when `DATABASE_URL_POOLED` is absent does it fall
 *   back to the integration-managed `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED`.
 *   If any `SOCIALFUSION_PRODUCTION_*` integration var exists without a pooled
 *   URL, fails closed without falling back to direct/Accelerate URLs.
 * - Local dev: prefers a pooled `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED`.
 *   Never falls back to direct `SOCIALFUSION_PRODUCTION_DATABASE_URL` or
 *   Accelerate URLs. When standard local variables are used, accepts pooled
 *   `DATABASE_URL_POOLED` or local `DATABASE_URL` for local dev compatibility.
 */
export function resolveRuntimeDatabaseUrl(env: EnvRecord = process.env): ResolvedDatabaseUrl {
  const environment = detectDeploymentEnvironment(env);

  if (environment === "vercel-preview") {
    const previewPooled = nonEmpty(env[VERCEL_PRISMA_ENV_KEYS.pooled]);
    if (!previewPooled) {
      throw new DatabaseConfigError(
        `Preview runtime requires isolated ${VERCEL_PRISMA_ENV_KEYS.pooled}. Refusing to fall back to Production or unprefixed database variables.`,
      );
    }
    return {
      url: assertPooledRuntimeUrl(previewPooled, VERCEL_PRISMA_ENV_KEYS.pooled),
      source: VERCEL_PRISMA_ENV_KEYS.pooled,
      environment,
    };
  }

  if (environment === "vercel-production") {
    const standardPooled = nonEmpty(env[STANDARD_DB_ENV_KEYS.pooled]);
    if (standardPooled) {
      return {
        url: assertPooledRuntimeUrl(standardPooled, STANDARD_DB_ENV_KEYS.pooled),
        source: STANDARD_DB_ENV_KEYS.pooled,
        environment,
      };
    }

    const vercelPooled = nonEmpty(env[VERCEL_PRISMA_ENV_KEYS.pooled]);
    if (vercelPooled) {
      return {
        url: assertPooledRuntimeUrl(vercelPooled, VERCEL_PRISMA_ENV_KEYS.pooled),
        source: VERCEL_PRISMA_ENV_KEYS.pooled,
        environment,
      };
    }

    if (hasAnyVercelIntegrationVar(env)) {
      throw new DatabaseConfigError(
        `Production runtime requires ${STANDARD_DB_ENV_KEYS.pooled} or ${VERCEL_PRISMA_ENV_KEYS.pooled} when Vercel Prisma Postgres integration variables are present. Refusing to fall back to a direct or Accelerate connection.`,
      );
    }

    throw new DatabaseConfigError(
      `Production runtime requires a pooled PostgreSQL connection (${STANDARD_DB_ENV_KEYS.pooled} or ${VERCEL_PRISMA_ENV_KEYS.pooled}).`,
    );
  }

  // Local development
  const vercelPooled = nonEmpty(env[VERCEL_PRISMA_ENV_KEYS.pooled]);
  if (vercelPooled) {
    return {
      url: assertPooledRuntimeUrl(vercelPooled, VERCEL_PRISMA_ENV_KEYS.pooled),
      source: VERCEL_PRISMA_ENV_KEYS.pooled,
      environment,
    };
  }

  const standardPooled = nonEmpty(env[STANDARD_DB_ENV_KEYS.pooled]);
  const standardUrl = nonEmpty(env[STANDARD_DB_ENV_KEYS.url]);

  if (hasAnyVercelIntegrationVar(env) && !standardPooled && !standardUrl) {
    if (
      nonEmpty(env[VERCEL_PRISMA_ENV_KEYS.accelerate]) &&
      !nonEmpty(env[VERCEL_PRISMA_ENV_KEYS.direct]) &&
      !nonEmpty(env[VERCEL_PRISMA_ENV_KEYS.postgresAlias])
    ) {
      throw new DatabaseConfigError(
        `${VERCEL_PRISMA_ENV_KEYS.accelerate} uses the prisma+postgres:// Accelerate protocol and cannot be used as the @prisma/adapter-pg runtime URL. Set ${VERCEL_PRISMA_ENV_KEYS.pooled} or ${STANDARD_DB_ENV_KEYS.url}.`,
      );
    }
    throw new DatabaseConfigError(
      `Runtime requires ${VERCEL_PRISMA_ENV_KEYS.pooled} when Vercel Prisma Postgres integration variables are present. Refusing to fall back to a direct or Accelerate connection.`,
    );
  }

  if (standardPooled) {
    return {
      url: assertPooledRuntimeUrl(standardPooled, STANDARD_DB_ENV_KEYS.pooled),
      source: STANDARD_DB_ENV_KEYS.pooled,
      environment,
    };
  }

  if (standardUrl) {
    return {
      url: validatePostgresUrl(standardUrl, STANDARD_DB_ENV_KEYS.url),
      source: STANDARD_DB_ENV_KEYS.url,
      environment,
    };
  }

  throw new DatabaseConfigError(
    `Missing database configuration. Set ${VERCEL_PRISMA_ENV_KEYS.pooled}, ${STANDARD_DB_ENV_KEYS.pooled}, or ${STANDARD_DB_ENV_KEYS.url}.`,
  );
}

/**
 * Resolves the direct (non-pooled) PostgreSQL connection for Prisma CLI migrations.
 *
 * Isolation rules:
 * - Vercel Preview: ONLY accepts `SOCIALFUSION_PRODUCTION_DATABASE_URL` or
 *   `SOCIALFUSION_PRODUCTION_POSTGRES_URL` (must be non-pooled). Never falls
 *   back to unprefixed/Production variables.
 * - Vercel Production: prefers an explicitly configured direct
 *   `DATABASE_URL_UNPOOLED` override, validated as non-pooled (never silently
 *   falls back if invalid). Only when `DATABASE_URL_UNPOOLED` is absent does it
 *   fall back to `SOCIALFUSION_PRODUCTION_DATABASE_URL`, then
 *   `SOCIALFUSION_PRODUCTION_POSTGRES_URL`. If no integration vars exist,
 *   accepts direct `DATABASE_URL` (must be non-pooled).
 * - Local dev: prefers `SOCIALFUSION_PRODUCTION_DATABASE_URL`, then
 *   `SOCIALFUSION_PRODUCTION_POSTGRES_URL` (so an explicit Vercel CLI override
 *   is not shadowed by local `.env`), then `DATABASE_URL_UNPOOLED`, then
 *   `DATABASE_URL` (must be non-pooled).
 */
export function resolveMigrationDatabaseUrl(env: EnvRecord = process.env): ResolvedDatabaseUrl {
  const environment = detectDeploymentEnvironment(env);

  if (environment === "vercel-preview") {
    const previewDirect = nonEmpty(env[VERCEL_PRISMA_ENV_KEYS.direct]);
    if (previewDirect) {
      return {
        url: assertDirectMigrationUrl(previewDirect, VERCEL_PRISMA_ENV_KEYS.direct),
        source: VERCEL_PRISMA_ENV_KEYS.direct,
        environment,
      };
    }
    const previewAlias = nonEmpty(env[VERCEL_PRISMA_ENV_KEYS.postgresAlias]);
    if (previewAlias) {
      return {
        url: assertDirectMigrationUrl(previewAlias, VERCEL_PRISMA_ENV_KEYS.postgresAlias),
        source: VERCEL_PRISMA_ENV_KEYS.postgresAlias,
        environment,
      };
    }
    throw new DatabaseConfigError(
      `Preview migrations require an isolated direct connection (${VERCEL_PRISMA_ENV_KEYS.direct} or ${VERCEL_PRISMA_ENV_KEYS.postgresAlias}). Refusing to fall back to Production, pooled, or unprefixed variables.`,
    );
  }

  if (environment === "vercel-production") {
    const unpooled = nonEmpty(env[STANDARD_DB_ENV_KEYS.unpooled]);
    if (unpooled) {
      return {
        url: assertDirectMigrationUrl(unpooled, STANDARD_DB_ENV_KEYS.unpooled),
        source: STANDARD_DB_ENV_KEYS.unpooled,
        environment,
      };
    }

    const vercelDirect = nonEmpty(env[VERCEL_PRISMA_ENV_KEYS.direct]);
    if (vercelDirect) {
      return {
        url: assertDirectMigrationUrl(vercelDirect, VERCEL_PRISMA_ENV_KEYS.direct),
        source: VERCEL_PRISMA_ENV_KEYS.direct,
        environment,
      };
    }
    const vercelAlias = nonEmpty(env[VERCEL_PRISMA_ENV_KEYS.postgresAlias]);
    if (vercelAlias) {
      return {
        url: assertDirectMigrationUrl(vercelAlias, VERCEL_PRISMA_ENV_KEYS.postgresAlias),
        source: VERCEL_PRISMA_ENV_KEYS.postgresAlias,
        environment,
      };
    }

    if (hasAnyVercelIntegrationVar(env)) {
      throw new DatabaseConfigError(
        `Production migrations require a direct connection (${STANDARD_DB_ENV_KEYS.unpooled}, ${VERCEL_PRISMA_ENV_KEYS.direct}, or ${VERCEL_PRISMA_ENV_KEYS.postgresAlias}) when Vercel Prisma Postgres integration variables are present. Refusing to run migrations over a pooled or Accelerate URL.`,
      );
    }

    const standardUrl = nonEmpty(env[STANDARD_DB_ENV_KEYS.url]);
    if (standardUrl) {
      return {
        url: assertDirectMigrationUrl(standardUrl, STANDARD_DB_ENV_KEYS.url),
        source: STANDARD_DB_ENV_KEYS.url,
        environment,
      };
    }

    throw new DatabaseConfigError(
      `Production migrations require a direct PostgreSQL URL (${STANDARD_DB_ENV_KEYS.unpooled} or ${VERCEL_PRISMA_ENV_KEYS.direct}).`,
    );
  }

  // Local development
  const candidates: readonly (readonly [string, string | undefined])[] = [
    [VERCEL_PRISMA_ENV_KEYS.direct, nonEmpty(env[VERCEL_PRISMA_ENV_KEYS.direct])],
    [VERCEL_PRISMA_ENV_KEYS.postgresAlias, nonEmpty(env[VERCEL_PRISMA_ENV_KEYS.postgresAlias])],
    [STANDARD_DB_ENV_KEYS.unpooled, nonEmpty(env[STANDARD_DB_ENV_KEYS.unpooled])],
    [STANDARD_DB_ENV_KEYS.url, nonEmpty(env[STANDARD_DB_ENV_KEYS.url])],
  ];
  for (const [source, value] of candidates) {
    if (value) {
      return {
        url: assertDirectMigrationUrl(value, source),
        source,
        environment,
      };
    }
  }

  if (nonEmpty(env[VERCEL_PRISMA_ENV_KEYS.accelerate])) {
    throw new DatabaseConfigError(
      `${VERCEL_PRISMA_ENV_KEYS.accelerate} uses the prisma+postgres:// Accelerate protocol and cannot be used for Prisma CLI migrations. Provide ${STANDARD_DB_ENV_KEYS.unpooled} or ${VERCEL_PRISMA_ENV_KEYS.direct}.`,
    );
  }

  throw new DatabaseConfigError(
    `Missing direct migration database URL. Set ${STANDARD_DB_ENV_KEYS.unpooled} or ${VERCEL_PRISMA_ENV_KEYS.direct}.`,
  );
}

/**
 * Resolves the datasource URL passed to `prisma.config.ts`.
 * Returns `""` in local environments with no database env vars so `prisma generate`
 * and `prisma validate` continue working before `.env` is created.
 */
export function resolvePrismaConfigDatasourceUrl(env: EnvRecord = process.env): string {
  const environment = detectDeploymentEnvironment(env);
  if (environment === "local" && !hasAnyDatabaseEnvVar(env)) {
    return "";
  }
  return resolveMigrationDatabaseUrl(env).url;
}
