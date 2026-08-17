import "dotenv/config";
import { z } from "zod";

/**
 * Central, strictly-validated environment configuration.
 * The process refuses to start on an invalid/missing required value.
 */

const booleanFromString = z
  .enum(["true", "false", "1", "0"])
  .transform((v) => v === "true" || v === "1");

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default("0.0.0.0"),

  // Telegram
  TELEGRAM_BOT_TOKEN: z.string().min(1, "TELEGRAM_BOT_TOKEN is required"),
  BOT_MODE: z.enum(["polling", "webhook"]).default("polling"),
  TELEGRAM_WEBHOOK_URL: z.string().url().optional().or(z.literal("")),
  WEBHOOK_SECRET: z.string().optional().or(z.literal("")),
  BOT_ENABLED: booleanFromString.default("true"),

  // ZST API
  ZST_API_BASE_URL: z.string().url().optional().or(z.literal("")),
  ZST_API_KEY: z.string().optional().or(z.literal("")),
  ZST_TIMEOUT_MS: z.coerce.number().int().min(500).default(15000),
  ZST_MIN_INTERVAL_MS: z.coerce.number().int().min(0).default(250),
  ZST_ENDPOINTS_JSON: z.string().optional().or(z.literal("")),

  // PostgreSQL
  DATABASE_URL: z.string().optional().or(z.literal("")),

  // Redis
  REDIS_URL: z.string().optional().or(z.literal("")),

  // Storage
  STORAGE_DRIVER: z.enum(["s3", "local"]).default("local"),
  STORAGE_ENDPOINT: z.string().optional().or(z.literal("")),
  STORAGE_BUCKET: z.string().optional().or(z.literal("")),
  STORAGE_ACCESS_KEY_ID: z.string().optional().or(z.literal("")),
  STORAGE_SECRET_ACCESS_KEY: z.string().optional().or(z.literal("")),
  STORAGE_REGION: z.string().default("auto"),
  STORAGE_PUBLIC_BASE_URL: z.string().optional().or(z.literal("")),
  STORAGE_LOCAL_DIR: z.string().default("./tmp/storage"),

  // Worker / processing
  MAX_WORKERS: z.coerce.number().int().min(1).max(64).default(2),
  MAX_USER_ACTIVE_JOBS: z.coerce.number().int().min(1).max(20).default(2),
  FFMPEG_PATH: z.string().default("ffmpeg"),
  FFPROBE_PATH: z.string().default("ffprobe"),
  MAX_TRANSCODE_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(1),
  OUTPUT_CONTAINER: z.enum(["mp4", "mkv"]).default("mp4"),

  // Sessions / tokens
  SESSION_TTL: z.coerce.number().int().min(60).default(900),
  DOWNLOAD_TOKEN_TTL: z.coerce.number().int().min(60).default(3600),
  MAX_TELEGRAM_FILE_BYTES: z.coerce.number().int().min(1).default(50 * 1024 * 1024),
  MEDIA_FILE_TTL: z.coerce.number().int().min(300).default(7 * 24 * 3600),

  // Rate limits
  SEARCH_PER_MINUTE: z.coerce.number().int().min(1).default(10),
  SEARCH_PER_HOUR: z.coerce.number().int().min(1).default(50),
  DOWNLOAD_ENDPOINT_PER_MINUTE: z.coerce.number().int().min(1).default(10),

  // Admin
  ADMIN_TELEGRAM_IDS: z.string().optional().or(z.literal("")),
  MAINTENANCE_MODE: booleanFromString.default("false"),

  // Logging
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  LOG_PRETTY: booleanFromString.default("false"),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    // Fail fast with a readable report — never print secret values.
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    // eslint-disable-next-line no-console
    console.error(`Invalid environment configuration:\n${issues}`);
    process.exit(1);
  }
  return parsed.data;
}

export const env: Env = loadEnv();

export function isAdmin(telegramUserId: number): boolean {
  const ids = (env.ADMIN_TELEGRAM_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number);
  return ids.includes(telegramUserId);
}

export const TELEGRAM_FILE_LIMIT_BYTES = 50 * 1024 * 1024; // Bot API hard limit
