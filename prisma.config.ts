import { config as loadEnv } from "dotenv";
import { defineConfig } from "prisma/config";

// Load .env for Prisma CLI commands. When a prisma.config.ts exists, Prisma no
// longer auto-loads .env, so we do it here. (The Next.js app loads .env on its
// own; this only affects `prisma` CLI invocations like migrate/generate.)
loadEnv();

// The CLI connects directly for schema operations. Client generation must also
// work in a clean install with no database credentials. Database commands
// themselves require a configured datasource; never supply an ambient URL.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    url: process.env.DIRECT_URL || process.env.DATABASE_URL,
  },
});
