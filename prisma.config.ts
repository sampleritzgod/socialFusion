import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";
import { resolvePrismaConfigDatasourceUrl } from "./src/lib/db-config";

// Prisma 7 disables automatic .env loading when prisma.config.ts is present.
// Load local `.env` if present (without overriding exported shell vars) so
// Prisma CLI commands work out of the box while `prisma generate` still
// succeeds when no `.env` file exists.
if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Prisma CLI migrations require a direct (non-pooled) PostgreSQL connection.
  // Supports Vercel Marketplace Prisma Postgres (`SOCIALFUSION_PRODUCTION_*`)
  // and local `DATABASE_URL_UNPOOLED`; never falls back to a pooler URL or
  // from Preview to Production.
  datasource: {
    url: resolvePrismaConfigDatasourceUrl(process.env),
  },
});
