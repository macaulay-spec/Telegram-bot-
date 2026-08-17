import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { db } from "./client.js";
import { logger } from "../logger.js";

/**
 * Minimal, ordered SQL migration runner.
 * Every migration file in ./migrations is applied exactly once,
 * recorded in schema_migrations.
 */

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "migrations");

export async function runMigrations(): Promise<string[]> {
  const applied: string[] = [];
  if (!db.isConfigured()) {
    logger.warn("DATABASE_URL not set — skipping migrations");
    return applied;
  }
  const pool = await db.getPool();
  await pool.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name TEXT PRIMARY KEY,
       applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
     )`,
  );

  const files = (await readdir(MIGRATIONS_DIR))
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const file of files) {
    const { rowCount } = await pool.query(
      "SELECT 1 FROM schema_migrations WHERE name = $1",
      [file],
    );
    if (rowCount && rowCount > 0) continue;

    const sql = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      await client.query("COMMIT");
      applied.push(file);
      logger.info({ migration: file }, "Migration applied");
    } catch (err) {
      await client.query("ROLLBACK");
      logger.error({ migration: file, err }, "Migration failed");
      throw err;
    } finally {
      client.release();
    }
  }
  return applied;
}

// CLI entrypoint: `npm run migrate`
const isCliEntry =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isCliEntry) {
  runMigrations()
    .then((applied) => {
      logger.info({ applied }, `Migrations complete (${applied.length} applied)`);
      return db.close();
    })
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
}
