/**
 * Bot/API server entrypoint.
 *
 * Responsibilities:
 *  - run the Telegram bot (long polling in dev, webhook in production)
 *  - HTTP API: /health, /health/ready, /download/:token, /webhook/<secret>
 *  - graceful shutdown with safe recovery
 *
 * Media processing NEVER happens in this process — see worker/mediaWorker.ts.
 */

import Fastify from "fastify";
import { webhookCallback } from "grammy";
import { env } from "./config/env.js";
import { logger } from "./logger.js";
import { runMigrations } from "./database/index.js";
import { db } from "./database/client.js";
import { redis } from "./services/cache/redis.js";
import { queueManager } from "./services/queue/queues.js";
import { findDownloadByToken, touchDownload } from "./services/downloads/tokens.js";
import { storage } from "./services/storage/storage.js";
import { checkRateLimit, downloadEndpointRule } from "./services/cache/rateLimit.js";
import { bot } from "./bot/bot.js";

async function main(): Promise<void> {
  // 1. Database migrations (best-effort at startup; worker also ensures).
  await runMigrations().catch((err) => {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "Migrations failed at startup — will retry on demand");
  });

  // 2. Register bot middleware/commands/callbacks.
  await import("./bot/register.js");

  // 3. Fastify HTTP API.
  const app = Fastify({
    logger: false,
    trustProxy: true,
    bodyLimit: 1 * 1024 * 1024,
  });

  app.get("/health", async () => ({
    status: "ok",
    service: "moviebox-telegram-bot",
    uptimeSeconds: Math.round(process.uptime()),
    database: await db.health(),
    redis: await redis.health(),
    storage: await storage.health(),
    worker: "see /health/ready",
  }));

  app.get("/health/ready", async (_req, reply) => {
    const ready = {
      status: "ok",
      database: await db.health(),
      redis: await redis.health(),
      storage: await storage.health(),
      bot: env.BOT_ENABLED ? "configured" : "disabled",
      worker: "separate process",
    };
    // Ready when core dependencies are available; bot/worker may be separate.
    if (ready.database === "disconnected" && ready.redis === "disconnected") {
      return reply.code(503).send({ ...ready, status: "degraded" });
    }
    return ready;
  });

  /**
   * Secure download endpoint (spec §25).
   * - cryptographically random, expiring tokens
   * - bound to a specific media object — arbitrary URLs are impossible
   * - rate-limited per IP
   */
  app.get("/download/:token", async (req, reply) => {
    const token = (req.params as { token: string }).token;
    if (!/^[a-f0-9]{64}$/.test(token)) {
      return reply.code(400).send({ error: "Invalid token format" });
    }
    const clientIp = req.ip;
    const limit = await checkRateLimit(`ip:${clientIp}`, downloadEndpointRule);
    if (!limit.allowed) {
      return reply.code(429).send({ error: "Too many requests — slow down." });
    }

    const record = await findDownloadByToken(token);
    if (!record) {
      logger.warn({ tokenHash: "…", ip: clientIp }, "Unknown/expired download token");
      return reply.code(404).send({ error: "Link not found or expired." });
    }

    await touchDownload(record.id);

    // Local driver: stream directly. S3: 302 to a fresh presigned URL.
    const stream = await storage.openStream(record.storageKey);
    if (stream) {
      reply.header("Content-Type", "video/mp4");
      reply.header(
        "Content-Disposition",
        `attachment; filename="${encodeURIComponent(record.title.replaceAll('"', ""))}-${record.quality}.mp4"`,
      );
      reply.header("Content-Length", String(stream.size));
      return reply.send(stream.stream);
    }
    const url = await storage.temporaryUrl(record.storageKey, Math.min(3600, env.DOWNLOAD_TOKEN_TTL));
    return reply.redirect(url, 302);
  });

  // Telegram webhook endpoint (only when BOT_MODE=webhook).
  if (env.BOT_MODE === "webhook") {
    const secret = env.WEBHOOK_SECRET;
    if (!secret || !env.TELEGRAM_WEBHOOK_URL) {
      logger.warn("BOT_MODE=webhook but WEBHOOK_SECRET/TELEGRAM_WEBHOOK_URL missing — webhook disabled");
    } else {
      app.post(`/webhook/${secret}`, async (req, reply) => {
        await webhookCallback(bot, "fastify")(req, reply);
      });
      app.get(`/webhook/${secret}`, async () => ({ ok: true }));
    }
  }

  // 4. Start HTTP server.
  await app.listen({ port: env.PORT, host: env.HOST });
  logger.info({ port: env.PORT }, "HTTP API listening");

  // 5. Start the Telegram bot.
  if (env.BOT_ENABLED) {
    if (env.BOT_MODE === "webhook" && env.TELEGRAM_WEBHOOK_URL && env.WEBHOOK_SECRET) {
      const secretPath = `/webhook/${env.WEBHOOK_SECRET}`;
      const publicPath = env.TELEGRAM_WEBHOOK_URL.replace(/\/+$/, "");
      await bot.api.setWebhook(`${publicPath}${secretPath}`, {
        drop_pending_updates: false,
        allowed_updates: ["message", "callback_query"],
      });
      logger.info({ webhook: `${publicPath}${secretPath}` }, "Telegram webhook set");
    } else {
      logger.info("Starting Telegram long polling");
      await bot.init(); // verifies the token (fails fast if invalid)
      bot.start({
        drop_pending_updates: false,
        onStart: (info) => logger.info({ username: info.username }, "Telegram bot polling started"),
      });
    }
  } else {
    logger.warn("BOT_ENABLED=false — Telegram connection disabled");
  }

  // 6. Graceful shutdown (spec §39/§40).
  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, "Shutting down…");
    try {
      await bot.stop();
    } catch {
      /* noop */
    }
    await app.close().catch(() => undefined);
    await queueManager.closeAll().catch(() => undefined);
    await db.close().catch(() => undefined);
    await redis.close().catch(() => undefined);
    logger.info("Shutdown complete");
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("unhandledRejection", (reason) => {
    logger.error({ err: reason instanceof Error ? reason.message : String(reason) }, "Unhandled rejection");
  });
}

main().catch((err) => {
  logger.fatal({ err: err instanceof Error ? err.stack : String(err) }, "Fatal startup error");
  process.exit(1);
});
