import "dotenv/config";
import fs from "node:fs";
import type { PoolConfig } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const rawConnectionString = process.env.DATABASE_URL;
if (!rawConnectionString) {
  throw new Error("DATABASE_URL is not configured.");
}

function buildPoolConfig(connectionString: string): PoolConfig {
  const parsed = new URL(connectionString);
  const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();
  const isLocalHost =
    parsed.hostname === "localhost" ||
    parsed.hostname === "127.0.0.1" ||
    parsed.hostname === "::1";

  const defaultMax = process.env.VERCEL ? "3" : "6";
  const maxPool = Math.max(
    1,
    Math.min(20, Number.parseInt(process.env.DB_POOL_MAX || defaultMax, 10) || Number(defaultMax)),
  );

  const caEnv = process.env.DATABASE_SSL_CA?.trim();
  let ssl: PoolConfig["ssl"];

  if (caEnv) {
    const caContent = caEnv.includes("BEGIN CERTIFICATE")
      ? caEnv
      : fs.readFileSync(caEnv, "utf8");
    parsed.searchParams.delete("sslmode");
    ssl = { ca: caContent, rejectUnauthorized: true };
  } else if (sslMode === "require" || (!isLocalHost && sslMode !== "disable")) {
    // Strip sslmode so node-postgres v8 respects our TLS config when connecting to managed DBs without a local CA file
    parsed.searchParams.delete("sslmode");
    ssl = { rejectUnauthorized: false };
  }

  return {
    connectionString: parsed.toString(),
    ssl,
    max: maxPool,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
  };
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const adapter = new PrismaPg(buildPoolConfig(rawConnectionString));

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter,
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
