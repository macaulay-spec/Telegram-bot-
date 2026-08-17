import pg from "pg";
import { env } from "../config/env.js";
import { logger } from "../logger.js";

/**
 * PostgreSQL client (Supabase-compatible).
 * Connections are lazy and resilient: the app keeps running when the
 * database is temporarily unavailable and recovers automatically.
 */
export class Database {
  private pool: pg.Pool | null = null;
  private connecting: Promise<pg.Pool> | null = null;

  isConfigured(): boolean {
    return Boolean(env.DATABASE_URL);
  }

  async getPool(): Promise<pg.Pool> {
    const databaseUrl = env.DATABASE_URL;
    if (!databaseUrl) {
      throw new Error("DATABASE_URL is not configured");
    }
    if (this.pool) return this.pool;
    if (!this.connecting) {
      this.connecting = this.connect().catch((err) => {
        this.connecting = null;
        throw err;
      });
    }
    return this.connecting;
  }

  private async connect(): Promise<pg.Pool> {
    const databaseUrl = env.DATABASE_URL;
    if (!databaseUrl) {
      throw new Error("DATABASE_URL is not configured");
    }
    const pool = new pg.Pool({
      connectionString: databaseUrl,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      // Never log query parameters (may contain sensitive data).
      ssl: databaseUrl.includes("sslmode=require")
        ? { rejectUnauthorized: false }
        : undefined,
    });
    pool.on("error", (err) => {
      logger.error({ err: err.message }, "PostgreSQL pool error");
    });
    // Verify connectivity once; on failure the pool cleans up by itself.
    const client = await pool.connect();
    client.release();
    logger.info("PostgreSQL connected");
    this.pool = pool;
    return pool;
  }

  /** Run a query; returns rows. Never throws on connectivity issues unless `required`. */
  async query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params?: unknown[],
    opts: { required?: boolean } = {},
  ): Promise<pg.QueryResult<T> | null> {
    try {
      const pool = await this.getPool();
      return await pool.query<T>(text, params as never[]);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (opts.required) throw err;
      logger.warn({ err: message, query: text.slice(0, 80) }, "Database query skipped (degraded mode)");
      return null;
    }
  }

  async health(): Promise<"connected" | "disconnected"> {
    if (!this.isConfigured()) return "disconnected";
    try {
      const pool = await this.getPool();
      await pool.query("SELECT 1");
      return "connected";
    } catch {
      return "disconnected";
    }
  }

  async close(): Promise<void> {
    if (this.pool) {
      await this.pool.end().catch(() => undefined);
      this.pool = null;
    }
  }
}

export const db = new Database();
