// import { existsSync } from "node:fs";
// import { defineConfig } from "prisma/config";

// // Prisma 7 disables automatic .env loading when prisma.config.ts is present.
// // Load local `.env` if present (without overriding exported shell vars) so
// // Prisma CLI commands work out of the box while `prisma generate` still
// // succeeds when no `.env` file exists.
// if (existsSync(".env")) {
//   process.loadEnvFile(".env");
// }

// export default defineConfig({
//   schema: "prisma/schema.prisma",
//   migrations: { path: "prisma/migrations" },
//   datasource: { url: process.env.DATABASE_URL ?? "" },
// });
import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    url: process.env.DATABASE_URL_UNPOOLED ?? "",
  },
});