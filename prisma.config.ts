import { defineConfig } from "prisma/config";

// Prisma 7 reads the connection URL from here. `process.env` is used directly so
// that `prisma generate` still works without a database or .env file.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
