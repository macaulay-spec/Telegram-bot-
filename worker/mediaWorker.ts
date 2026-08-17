/**
 * Media worker — consumes BullMQ queues. NEVER runs inside the bot server.
 *
 * Queue
 *  ↓
 * Resolve authorized ZST media (fresh playback info)
 *  ↓
 * Retrieve permitted source
 *  ↓
 * FFprobe → inspect streams
 *  ↓
 * Find English subtitle (preferred, when available)
 *  ↓
 * Embed/remux subtitle where technically supported (soft track, no burn-in)
 *  ↓
 * Optional permitted optimization → final MP4
 *  ↓
 * Upload to object storage (retried via the media-upload queue)
 *  ↓
 * Generate secure temporary URL / Telegram file
 *  ↓
 * Send result to Telegram → cleanup temp files
 */

import { mkdir, rm } from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";
import { Worker, Queue } from "bullmq";
import { InlineKeyboard, InputFile } from "grammy";
import { env } from "../src/config/env.js";
import { logger } from "../src/logger.js";
import { runMigrations, db } from "../src/database/index.js";
import { redis } from "../src/services/cache/redis.js";
import { storage } from "../src/services/storage/storage.js";
import {
  getJobByDedupeKey,
  updateJobStatus,
} from "../src/services/jobs/jobs.js";
import { untrackActiveJob } from "../src/services/cache/rateLimit.js";
import {
  QUEUE_NAMES,
  mediaDedupeKey,
  type MediaJobPayload,
} from "../src/services/queue/queues.js";
import { processMedia } from "../src/services/media/processor.js";
import { getPlaybackInfo } from "../src/services/zst/index.js";
import { prepareDelivery } from "../src/services/delivery/delivery.js";
import { bot } from "../src/bot/bot.js";
import { MSG, formatSize } from "../src/bot/messages.js";
import { purgeExpiredDownloads } from "../src/services/downloads/tokens.js";
import { expireOldMedia } from "../src/services/jobs/jobs.js";

const connection = {
  host: redisHost(),
  port: redisPort(),
  username: redisUser(),
  password: redisPassword(),
  db: redisDb(),
};

function redisHost(): string {
  if (!env.REDIS_URL) return "localhost";
  return new URL(env.REDIS_URL).hostname;
}
function redisPort(): number {
  if (!env.REDIS_URL) return 6379;
  return Number(new URL(env.REDIS_URL).port || 6379);
}
function redisUser(): string | undefined {
  if (!env.REDIS_URL) return undefined;
  const u = new URL(env.REDIS_URL);
  return u.username ? decodeURIComponent(u.username) : undefined;
}
function redisPassword(): string | undefined {
  if (!env.REDIS_URL) return undefined;
  const u = new URL(env.REDIS_URL);
  return u.password ? decodeURIComponent(u.password) : undefined;
}
function redisDb(): number {
  if (!env.REDIS_URL) return 0;
  const match = env.REDIS_URL.match(/\/(\d+)$/);
  return match ? Number(match[1]) : 0;
}

const WORK_DIR = path.resolve("./tmp/worker");

async function notifyUser(telegramUserId: number, text: string, keyboard?: InlineKeyboard): Promise<void> {
  try {
    await bot.api.sendMessage(telegramUserId, text, {
      parse_mode: "HTML",
      reply_markup: keyboard,
    });
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err), telegramUserId },
      "Could not notify user",
    );
  }
}

/** Resolve fresh authorized media from ZST at execution time. */
async function resolveFreshMedia(payload: MediaJobPayload) {
  const item = {
    id: payload.mediaId,
    type: payload.mediaType,
    title: payload.title,
    year: null,
    rating: null,
    genres: [],
    overview: null,
    posterUrl: null,
    language: null,
    detailPath: payload.detailPath,
  };
  const opts =
    payload.season !== null && payload.episode !== null
      ? { season: payload.season, episode: payload.episode }
      : {};
  const info = await getPlaybackInfo(item, opts);
  const variant =
    info.variants.find((v) => v.quality === payload.quality) ??
    info.variants.find((v) => String(v.resolution) === payload.quality.toLowerCase().replace(/p$/i, "")) ??
    info.variants[0];
  const subtitle =
    payload.subtitle === "none"
      ? null
      : info.subtitles.find((s) => s.lang === payload.subtitle) ?? null;
  if (!variant) {
    throw new Error("The API no longer offers the requested quality");
  }
  return { variant, subtitle, info };
}

async function completeDelivery(params: {
  jobRecordId: string;
  payload: MediaJobPayload;
  storageKey: string;
  localPath: string;
  sizeBytes: number;
}): Promise<void> {
  const { jobRecordId, payload, storageKey, localPath, sizeBytes } = params;

  const delivery = await prepareDelivery({
    jobId: jobRecordId,
    telegramUserId: payload.telegramUserId,
    storageKey,
    mediaId: payload.mediaId,
    title: payload.title,
    quality: payload.quality,
    subtitle: payload.subtitle,
    sizeBytes,
  });

  const subtitleLabel = payload.subtitle === "none" ? "None" : payload.subtitle;

  if (delivery.method === "telegram") {
    try {
      const filename = path.basename(localPath);
      await bot.api.sendDocument(payload.telegramUserId, new InputFile(createReadStream(localPath), filename), {
        caption: `✅ ${payload.title}\n🎞 ${payload.quality} · 🇬🇧 ${subtitleLabel} · ${formatSize(sizeBytes)}`,
      });
      await notifyUser(payload.telegramUserId, `📥 <b>${payload.title}</b> delivered! Use /mydownloads any time.`, undefined);
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : String(err) }, "Telegram file send failed — falling back to secure URL");
      const urlDelivery = await prepareDelivery({
        jobId: jobRecordId,
        telegramUserId: payload.telegramUserId,
        storageKey,
        mediaId: payload.mediaId,
        title: payload.title,
        quality: payload.quality,
        subtitle: payload.subtitle,
        sizeBytes,
      });
      const keyboard = new InlineKeyboard().url("⬇️ Download", urlDelivery.downloadUrl!);
      await notifyUser(
        payload.telegramUserId,
        MSG.ready(payload.title, payload.quality, subtitleLabel, formatSize(sizeBytes), "Tap below to download."),
        keyboard,
      );
    }
  } else {
    const keyboard = new InlineKeyboard().url("⬇️ Download", delivery.downloadUrl!);
    await notifyUser(
      payload.telegramUserId,
      MSG.ready(payload.title, payload.quality, subtitleLabel, formatSize(sizeBytes), "Tap below to download. The link is temporary and will expire."),
      keyboard,
    );
  }
}

async function main(): Promise<void> {
  await runMigrations().catch((err) => logger.warn({ err }, "Worker migrations skipped"));

  // Upload worker — completes uploads handed off after processing failures.
  const uploadWorker = new Worker<{ storageKey: string; localPath: string; payload: MediaJobPayload; jobRecordId: string; sizeBytes: number }>(
    QUEUE_NAMES.MEDIA_UPLOAD,
    async (job) => {
      const { storageKey, localPath, payload, jobRecordId, sizeBytes } = job.data;
      try {
        await storage.put(storageKey, localPath, "video/mp4");
        await updateJobStatus(jobRecordId, "READY", { sizeBytes, storageKey });
        await completeDelivery({ jobRecordId, payload, storageKey, localPath, sizeBytes });
        await rm(path.dirname(localPath), { recursive: true, force: true }).catch(() => undefined);
      } catch (err) {
        logger.error({ err: err instanceof Error ? err.message : String(err) }, "Upload worker failed");
        throw err; // retried by BullMQ
      }
    },
    { connection, concurrency: 2 },
  );

  // Media processing worker — the main pipeline.
  const processingWorker = new Worker<MediaJobPayload>(
    QUEUE_NAMES.MEDIA_PROCESSING,
    async (job) => {
      const payload = job.data;
      const record = await getJobByDedupeKey(job.id ?? mediaDedupeKey(payload));
      const jobRecordId = record?.id;
      if (!jobRecordId) {
        logger.error({ dedupeKey: job.id }, "No DB record for queue job — skipping");
        return;
      }

      try {
        await updateJobStatus(jobRecordId, "FETCHING", { progress: 5 });

        // Fresh authorized media — temporary URLs are never reused across jobs.
        const { variant, subtitle } = await resolveFreshMedia(payload);
        payload.variantUrl = variant.url;
        payload.subtitleUrl = subtitle?.url ?? null;
        if (subtitle) payload.subtitle = subtitle.lang;

        const result = await processMedia(
          payload,
          {
            onProgress: async (status, progress, message) => {
              await updateJobStatus(jobRecordId, status, { progress });
              if (status === "FETCHING" || status === "UPLOADING") {
                await notifyUser(payload.telegramUserId, `⏳ <b>${payload.title}</b> — ${message ?? "processing…"} (${progress}%)`).catch(() => undefined);
              }
            },
            onError: async (error) => {
              await updateJobStatus(jobRecordId, "FAILED", { error });
              await notifyUser(payload.telegramUserId, `⚠️ <b>${payload.title}</b> failed: ${error.slice(0, 120)}`);
            },
          },
          WORK_DIR,
        );

        // Upload (in-process first; retried via media-upload queue on failure).
        try {
          await storage.put(result.storageKey, result.localFinalPath, "video/mp4");
        } catch (uploadErr) {
          logger.warn({ err: uploadErr instanceof Error ? uploadErr.message : String(uploadErr) }, "Upload failed — handing to upload queue");
          await new Queue(QUEUE_NAMES.MEDIA_UPLOAD, { connection }).add(
            "upload",
            {
              storageKey: result.storageKey,
              localPath: result.localFinalPath,
              payload,
              jobRecordId,
              sizeBytes: result.sizeBytes,
            },
            { attempts: 5, backoff: { type: "exponential", delay: 10_000 } },
          );
          await updateJobStatus(jobRecordId, "UPLOADING", { progress: 95 });
          return;
        }

        await updateJobStatus(jobRecordId, "READY", {
          sizeBytes: result.sizeBytes,
          storageKey: result.storageKey,
          progress: 100,
        });
        await completeDelivery({
          jobRecordId,
          payload,
          storageKey: result.storageKey,
          localPath: result.localFinalPath,
          sizeBytes: result.sizeBytes,
        });
        await rm(result.workDir, { recursive: true, force: true }).catch(() => undefined);
        await untrackActiveJob(payload.telegramUserId, job.id ?? "");
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error({ err: message, dedupeKey: job.id }, "Processing job failed");
        await updateJobStatus(jobRecordId, "FAILED", { error: message });
        await notifyUser(payload.telegramUserId, `⚠️ We couldn't prepare that media right now. (${payload.title})`);
        await untrackActiveJob(payload.telegramUserId, job.id ?? "");
        throw err; // BullMQ retries with backoff
      }
    },
    { connection, concurrency: env.MAX_WORKERS },
  );

  // Cleanup repeatable job: purge expired tokens + expire old media.
  const cleanupQueue = new Queue(QUEUE_NAMES.CLEANUP, { connection });
  await cleanupQueue.upsertJobScheduler(
    "cleanup-every-30m",
    { every: 30 * 60 * 1000 },
    { name: "run", data: { kind: "housekeeping" }, opts: { removeOnComplete: true, removeOnFail: 100 } },
  );
  const cleanupWorker = new Worker(
    QUEUE_NAMES.CLEANUP,
    async (job) => {
      if (job.data.kind !== "housekeeping") return;
      const [purgedTokens, expiredMedia] = await Promise.all([
        purgeExpiredDownloads().catch(() => 0),
        expireOldMedia(env.MEDIA_FILE_TTL).catch(() => 0),
      ]);
      // Also delete expired media from object storage.
      if (expiredMedia > 0) {
        logger.info({ expiredMedia }, "Expired media rows — storage objects removed lazily by admin cleanup");
      }
      logger.info({ purgedTokens, expiredMedia }, "Housekeeping complete");
    },
    { connection, concurrency: 1 },
  );

  processingWorker.on("failed", (job, err) => {
    logger.error({ jobId: job?.id, err: err.message }, "Job failed permanently");
  });
  processingWorker.on("error", (err) => logger.error({ err: err.message }, "Processing worker error"));
  uploadWorker.on("error", (err) => logger.error({ err: err.message }, "Upload worker error"));
  cleanupWorker.on("error", (err) => logger.error({ err: err.message }, "Cleanup worker error"));

  logger.info({ concurrency: env.MAX_WORKERS }, "Media worker started");

  const shutdown = async (): Promise<void> => {
    logger.info("Worker shutting down…");
    await Promise.allSettled([
      processingWorker.close(),
      uploadWorker.close(),
      cleanupWorker.close(),
      cleanupQueue.close(),
    ]);
    await db.close().catch(() => undefined);
    await redis.close().catch(() => undefined);
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

// Ensure the temp work dir exists.
await mkdir(WORK_DIR, { recursive: true });

main().catch((err) => {
  logger.fatal({ err: err instanceof Error ? err.stack : String(err) }, "Worker fatal error");
  process.exit(1);
});
