import "dotenv/config";
import { Pool, type PoolClient } from "pg";
import { buildPgPoolConfig } from "../src/lib/db/pg-config";

interface ColumnSpec {
  name: string;
  cast?: string;
}

interface TableCopySpec {
  table: string;
  orderBy: string;
  columns: ColumnSpec[];
  omitColumnInPass1?: string;
}

const TABLES: TableCopySpec[] = [
  {
    table: "Clinic",
    orderBy: '"createdAt" ASC',
    columns: [
      { name: "id" },
      { name: "slug" },
      { name: "name" },
      { name: "phone" },
      { name: "address" },
      { name: "timezone" },
      { name: "status", cast: '"ClinicStatus"' },
      { name: "isQueueOpen" },
      { name: "qrCheckInKey" },
      { name: "qrEnabled" },
      { name: "qrAutoIssueToken" },
      { name: "qrRequirePin" },
      { name: "qrDailyPin" },
      { name: "maxDoctors" },
      { name: "maxDisplays" },
      { name: "maskPatientName" },
      { name: "voiceAnnounce" },
      { name: "tickerMessage" },
      { name: "queueVersion" },
      { name: "createdAt" },
      { name: "updatedAt" },
    ],
  },
  {
    table: "User",
    orderBy: '"createdAt" ASC',
    columns: [
      { name: "id" },
      { name: "clinicId" },
      { name: "name" },
      { name: "username" },
      { name: "passwordHash" },
      { name: "role", cast: '"UserRole"' },
      { name: "isActive" },
      { name: "sessionVersion" },
      { name: "createdAt" },
      { name: "updatedAt" },
    ],
  },
  {
    table: "DoctorProfile",
    orderBy: '"createdAt" ASC',
    columns: [
      { name: "id" },
      { name: "clinicId" },
      { name: "userId" },
      { name: "displayName" },
      { name: "specialty" },
      { name: "roomNumber" },
      { name: "tokenPrefix" },
      { name: "availability", cast: '"DoctorAvailability"' },
      { name: "avgConsultMins" },
      { name: "isActive" },
      { name: "createdAt" },
      { name: "updatedAt" },
    ],
  },
  {
    table: "DisplayScreen",
    orderBy: '"createdAt" ASC',
    columns: [
      { name: "id" },
      { name: "clinicId" },
      { name: "name" },
      { name: "displayKey" },
      { name: "doctorFilterIds", cast: "text[]" },
      { name: "isActive" },
      { name: "createdAt" },
      { name: "updatedAt" },
    ],
  },
  {
    table: "Patient",
    orderBy: '"createdAt" ASC',
    columns: [
      { name: "id" },
      { name: "clinicId" },
      { name: "uhid" },
      { name: "fullName" },
      { name: "normalizedName" },
      { name: "phone" },
      { name: "age" },
      { name: "gender" },
      { name: "createdAt" },
      { name: "updatedAt" },
    ],
  },
  {
    table: "QueueToken",
    orderBy: '"createdAt" ASC',
    omitColumnInPass1: "transferredToId",
    columns: [
      { name: "id" },
      { name: "clinicId" },
      { name: "doctorId" },
      { name: "patientId" },
      { name: "queueDate" },
      { name: "tokenNumber" },
      { name: "tokenCode" },
      { name: "queueOrder", cast: "bigint" },
      { name: "source", cast: '"TokenSource"' },
      { name: "visitType", cast: '"VisitType"' },
      { name: "trackSecret" },
      { name: "priority", cast: '"TokenPriority"' },
      { name: "status", cast: '"TokenStatus"' },
      { name: "notes" },
      { name: "transferredToId" },
      { name: "recallCount" },
      { name: "calledAt" },
      { name: "completedAt" },
      { name: "createdAt" },
      { name: "updatedAt" },
    ],
  },
  {
    table: "TokenEvent",
    orderBy: '"createdAt" ASC',
    columns: [
      { name: "id" },
      { name: "tokenId" },
      { name: "actorUserId" },
      { name: "action", cast: '"TokenAction"' },
      { name: "note" },
      { name: "createdAt" },
    ],
  },
];

function redactEndpoint(urlStr: string): string {
  const u = new URL(urlStr);
  return `${u.hostname}:${u.port || "5432"}${u.pathname}`;
}

async function getRowCounts(
  client: Pool | PoolClient,
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const spec of TABLES) {
    const res = await client.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM "${spec.table}"`,
    );
    counts[spec.table] = res.rows[0]?.cnt ?? 0;
  }
  return counts;
}

async function verifyTargetTables(targetPool: Pool): Promise<void> {
  const res = await targetPool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
  );
  const existing = new Set(res.rows.map((r) => r.table_name));
  const missing = TABLES.map((t) => t.table).filter((t) => !existing.has(t));
  if (missing.length > 0) {
    throw new Error(
      `Target database is missing schema tables (${missing.join(", ")}). Run "npx prisma db push" against DIRECT_URL before migrating data.`,
    );
  }
}

async function copyTable(
  sourcePool: Pool,
  targetClient: PoolClient,
  spec: TableCopySpec,
): Promise<{ fetched: number; inserted: number; deferredTransfers: Array<{ id: string; toId: string }> }> {
  const colNamesSql = spec.columns.map((c) => `"${c.name}"`).join(", ");
  const srcRes = await sourcePool.query<Record<string, unknown>>(
    `SELECT ${colNamesSql} FROM "${spec.table}" ORDER BY ${spec.orderBy}`,
  );
  const rows = srcRes.rows;
  if (rows.length === 0) {
    return { fetched: 0, inserted: 0, deferredTransfers: [] };
  }

  const placeholders = spec.columns
    .map((c, idx) => `$${idx + 1}${c.cast ? `::${c.cast}` : ""}`)
    .join(", ");

  const insertSql = `INSERT INTO "${spec.table}" (${colNamesSql}) VALUES (${placeholders}) ON CONFLICT ("id") DO NOTHING`;
  let inserted = 0;
  const deferredTransfers: Array<{ id: string; toId: string }> = [];

  for (const row of rows) {
    if (spec.omitColumnInPass1 && row[spec.omitColumnInPass1]) {
      deferredTransfers.push({
        id: String(row.id),
        toId: String(row[spec.omitColumnInPass1]),
      });
    }

    const values = spec.columns.map((c) =>
      spec.omitColumnInPass1 && c.name === spec.omitColumnInPass1
        ? null
        : row[c.name],
    );
    const ins = await targetClient.query(insertSql, values);
    inserted += ins.rowCount ?? 0;
  }

  return { fetched: rows.length, inserted, deferredTransfers };
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const sourceUrl = process.env.SOURCE_DATABASE_URL?.trim();
  const targetUrl = (
    process.env.TARGET_DATABASE_URL ||
    process.env.DIRECT_URL ||
    ""
  ).trim();

  if (!sourceUrl || !targetUrl) {
    console.error(
      "Usage: Set SOURCE_DATABASE_URL (current Aiven URI) and TARGET_DATABASE_URL (or DIRECT_URL for Supabase) before running db:migrate-data.",
    );
    console.error(
      "Optional flag: --dry-run to verify connectivity and inspect row counts without writing.",
    );
    process.exit(1);
  }

  if (redactEndpoint(sourceUrl) === redactEndpoint(targetUrl)) {
    throw new Error(
      `Refusing to migrate: source and target point to the same database (${redactEndpoint(sourceUrl)}).`,
    );
  }

  console.log(`Source: ${redactEndpoint(sourceUrl)}`);
  console.log(`Target: ${redactEndpoint(targetUrl)}`);
  console.log(`Mode:   ${dryRun ? "DRY RUN (no writes)" : "LIVE COPY"}`);

  const sourcePool = new Pool(buildPgPoolConfig(sourceUrl, { forceSingle: true }));
  const targetPool = new Pool(buildPgPoolConfig(targetUrl, { forceSingle: true }));

  try {
    await sourcePool.query("SELECT 1");
    await targetPool.query("SELECT 1");
    await verifyTargetTables(targetPool);

    const sourceCounts = await getRowCounts(sourcePool);
    const targetBeforeCounts = await getRowCounts(targetPool);

    console.log("\nCurrent row counts (source -> target):");
    for (const spec of TABLES) {
      console.log(
        `  ${spec.table.padEnd(15)} ${String(sourceCounts[spec.table]).padStart(5)} -> ${String(targetBeforeCounts[spec.table]).padStart(5)}`,
      );
    }

    if (dryRun) {
      console.log("\nDry run complete. No changes were written to target.");
      return;
    }

    const targetClient = await targetPool.connect();
    try {
      await targetClient.query("BEGIN");
      const allDeferredTransfers: Array<{ id: string; toId: string }> = [];

      console.log("\nCopying tables...");
      for (const spec of TABLES) {
        const res = await copyTable(sourcePool, targetClient, spec);
        allDeferredTransfers.push(...res.deferredTransfers);
        console.log(
          `  ${spec.table.padEnd(15)} copied ${res.inserted} new row(s) of ${res.fetched}`,
        );
      }

      if (allDeferredTransfers.length > 0) {
        for (const link of allDeferredTransfers) {
          await targetClient.query(
            `UPDATE "QueueToken" SET "transferredToId" = $2 WHERE "id" = $1 AND "transferredToId" IS NULL`,
            [link.id, link.toId],
          );
        }
        console.log(
          `  QueueToken      linked ${allDeferredTransfers.length} transferredToId reference(s)`,
        );
      }

      await targetClient.query("COMMIT");
    } catch (err) {
      await targetClient.query("ROLLBACK");
      throw err;
    } finally {
      targetClient.release();
    }

    const targetAfterCounts = await getRowCounts(targetPool);
    let parityOk = true;
    console.log("\nPost-migration verification (source -> target):");
    for (const spec of TABLES) {
      const s = sourceCounts[spec.table];
      const t = targetAfterCounts[spec.table];
      if (t < s) parityOk = false;
      console.log(
        `  ${spec.table.padEnd(15)} ${String(s).padStart(5)} -> ${String(t).padStart(5)} ${t >= s ? "OK" : "MISMATCH"}`,
      );
    }

    if (!parityOk) {
      throw new Error("Target row counts are lower than source counts.");
    }
    console.log("\nMigration completed and verified cleanly.");
  } finally {
    await Promise.all([sourcePool.end(), targetPool.end()]);
  }
}

main().catch((err) => {
  console.error("\nMigration failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
