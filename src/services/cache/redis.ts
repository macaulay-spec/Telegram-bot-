import { Redis } from "ioredis";
import { env } from "../../config/env.js";
import { logger } from "../../logger.js";

/**
 * Shared Redis connection (used for sessions, caches, rate limits and BullMQ).
 * Lazy + resilient: the application keeps running while Redis is down and
 * reconnects automatically (ioredis default retry strategy).
 */
class RedisClient {
  private client: Redis | null = null;

  isConfigured(): boolean {
    return Boolean(env.REDIS_URL);
  }

  get(): Redis {
    if (!env.REDIS_URL) {
      throw new Error("REDIS_URL is not configured");
    }
    if (!this.client) {
      this.client = new Redis(env.REDIS_URL, {
        maxRetriesPerRequest: null, // required by BullMQ
        enableReadyCheck: true,
        lazyConnect: false,
        retryStrategy: (times) => Math.min(times * 500, 10_000),
      });
      let lastLoggedAt = 0;
      this.client.on("error", (err) => {
        // Log throttled — connection retries would otherwise flood the logs.
        const now = Date.now();
        if (now - lastLoggedAt > 30_000) {
          lastLoggedAt = now;
          logger.warn({ err: err.message }, "Redis unavailable (retrying)");
        }
      });
      this.client.on("ready", () => logger.info("Redis connected"));
    }
    return this.client;
  }

  async health(): Promise<"connected" | "disconnected"> {
    if (!this.isConfigured()) return "disconnected";
    try {
      const result = await Promise.race([
        this.get().ping(),
        new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), 2000)),
      ]);
      return result === "PONG" ? "connected" : "disconnected";
    } catch {
      return "disconnected";
    }
  }

  async close(): Promise<void> {
    if (this.client) {
      await this.client.quit().catch(() => undefined);
      this.client = null;
    }
  }
}

export const redis = new RedisClient();
