/**
 * Test bootstrap — runs before any test module import.
 * Never uses production secrets: every credential here is a dummy.
 */

process.env.NODE_ENV = "test";
process.env.TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "0000000000:TEST-TEST-TEST-TEST-TEST";
process.env.LOG_LEVEL = "silent";
process.env.ZST_MIN_INTERVAL_MS = "0";
process.env.ZST_TIMEOUT_MS = "2000";
process.env.DATABASE_URL = process.env.DATABASE_URL || "";
process.env.REDIS_URL = process.env.REDIS_URL || "";
process.env.STORAGE_DRIVER = "local";
process.env.STORAGE_LOCAL_DIR = "./tmp/test-storage";
