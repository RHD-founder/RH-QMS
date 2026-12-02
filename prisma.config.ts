import "dotenv/config";
import { defineConfig } from "prisma/config";

// Prefer DIRECT_URL (Supabase Session/Direct port 5432) for Prisma CLI push/migrations,
// falling back cleanly to DATABASE_URL when running `prisma generate` on Vercel builds.
const cliDatabaseUrl =
  process.env.DIRECT_URL?.trim() || process.env.DATABASE_URL?.trim() || "";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: cliDatabaseUrl,
  },
});
