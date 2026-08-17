import { describe, expect, it } from "vitest";
import { envSchema } from "../../src/config/env.js";

describe("environment validation", () => {
  it("rejects a missing bot token", () => {
    const result = envSchema.safeParse({ TELEGRAM_BOT_TOKEN: "" });
    expect(result.success).toBe(false);
  });

  it("rejects an invalid port", () => {
    const result = envSchema.safeParse({ TELEGRAM_BOT_TOKEN: "x", PORT: "99999" });
    expect(result.success).toBe(false);
  });

  it("applies safe defaults", () => {
    const result = envSchema.safeParse({ TELEGRAM_BOT_TOKEN: "123:abc" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.SESSION_TTL).toBe(900);
      expect(result.data.DOWNLOAD_TOKEN_TTL).toBe(3600);
      expect(result.data.MAX_USER_ACTIVE_JOBS).toBe(2);
      expect(result.data.MAX_TELEGRAM_FILE_BYTES).toBe(50 * 1024 * 1024);
    }
  });

  it("accepts full production-style input", () => {
    const result = envSchema.safeParse({
      TELEGRAM_BOT_TOKEN: "123:abc",
      ZST_API_BASE_URL: "https://api.zstlabs.cyou",
      ZST_API_KEY: "zv_live_x",
      DATABASE_URL: "postgres://u:p@host:5432/db",
      REDIS_URL: "redis://localhost:6379",
      STORAGE_DRIVER: "s3",
      STORAGE_ENDPOINT: "https://r2.example",
      STORAGE_BUCKET: "media",
      ADMIN_TELEGRAM_IDS: "1,2,3",
      BOT_MODE: "webhook",
      TELEGRAM_WEBHOOK_URL: "https://bot.example.com",
      WEBHOOK_SECRET: "abc123",
    });
    expect(result.success).toBe(true);
  });
});
