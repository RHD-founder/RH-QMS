import fs from "node:fs";
import type { PoolConfig } from "pg";

export interface PgPoolOptions {
  defaultMax?: number;
  forceSingle?: boolean;
}

/**
 * Build a node-postgres PoolConfig compatible with Aiven, Supabase Supavisor
 * (Transaction port 6543 and Session/Direct port 5432), and local Postgres.
 */
export function buildPgPoolConfig(
  connectionString: string,
  options: PgPoolOptions = {},
): PoolConfig {
  const parsed = new URL(connectionString);
  const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();
  const urlLimit = Number.parseInt(
    parsed.searchParams.get("connection_limit") || "",
    10,
  );

  // Strip Prisma-specific query flags so node-postgres receives a clean URI
  for (const key of ["pgbouncer", "connection_limit", "pool_timeout", "schema"]) {
    parsed.searchParams.delete(key);
  }

  const host = parsed.hostname.toLowerCase();
  const isLocalHost =
    host === "localhost" || host === "127.0.0.1" || host === "::1";
  const isSupabaseHost =
    host.endsWith(".supabase.co") || host.endsWith(".supabase.com");

  const isVercel = Boolean(process.env.VERCEL);
  const fallbackMax = options.defaultMax ?? (isVercel ? 1 : 6);
  const envMax = Number.parseInt(process.env.DB_POOL_MAX || "", 10);
  const resolvedMax = options.forceSingle
    ? 1
    : Number.isFinite(envMax)
      ? envMax
      : Number.isFinite(urlLimit)
        ? urlLimit
        : fallbackMax;

  const maxPool = Math.max(1, Math.min(20, resolvedMax));

  const caEnv = process.env.DATABASE_SSL_CA?.trim();
  let ssl: PoolConfig["ssl"];

  if (caEnv) {
    const caContent = caEnv.includes("BEGIN CERTIFICATE")
      ? caEnv
      : fs.readFileSync(caEnv, "utf8");
    parsed.searchParams.delete("sslmode");
    ssl = { ca: caContent, rejectUnauthorized: true };
  } else if (
    sslMode === "require" ||
    isSupabaseHost ||
    (!isLocalHost && sslMode !== "disable")
  ) {
    // Strip sslmode so node-postgres v8 honors explicit TLS settings on managed Postgres
    parsed.searchParams.delete("sslmode");
    ssl = { rejectUnauthorized: false };
  }

  return {
    connectionString: parsed.toString(),
    ssl,
    max: maxPool,
    idleTimeoutMillis: isVercel ? 5_000 : 20_000,
    connectionTimeoutMillis: 15_000,
    allowExitOnIdle: isVercel,
  };
}
