/**
 * BullMQ queue definitions.
 *
 * Queues:
 *  - media-processing — the heavy FFmpeg work (consumed by mediaWorker)
 *  - media-upload     — object-storage uploads (separate from processing)
 *  - cleanup          — repeatable expiry/cleanup of generated files
 *
 * Duplicate prevention: job IDs are deterministic, built from
 * mediaId + quality + subtitle + processing configuration. Identical output
 * that already exists (and is still valid) is reused, never re-processed.
 */

import { createHash } from "node:crypto";
import { Queue, QueueOptions, JobsOptions } from "bullmq";
import { env } from "../../config/env.js";
import { redis } from "../cache/redis.js";

export const QUEUE_NAMES = {
  MEDIA_PROCESSING: "media-processing",
  MEDIA_UPLOAD: "media-upload",
  CLEANUP: "cleanup",
} as const;

const queueOptions: QueueOptions = {
  connection: {
    host: redisHost(),
    port: redisPort(),
    username: redisUser(),
    password: redisPassword(),
    db: redisDb(),
  },
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: { age: 24 * 3600, count: 1000 },
    removeOnFail: { age: 7 * 24 * 3600, count: 5000 },
  },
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

export interface MediaJobPayload {
  telegramUserId: number;
  mediaId: string;
  mediaType: "movie" | "series";
  title: string;
  detailPath: string | null;
  season: number | null;
  episode: number | null;
  quality: string;
  subtitle: string; // "none" | lang code
  variantUrl: string; // authorized source URL captured at enqueue time
  subtitleUrl: string | null;
}

/** Deterministic dedupe key for identical processing requests. */
export function mediaDedupeKey(job: MediaJobPayload): string {
  const configHash = createHash("sha1")
    .update([env.OUTPUT_CONTAINER, "v1"].join("|"))
    .digest("hex")
    .slice(0, 8);
  return `media:${job.mediaId}:${job.season ?? "-"}:${job.episode ?? "-"}:${job.quality}:${job.subtitle}:${configHash}`;
}

export class QueueManager {
  private mediaProcessing: Queue<MediaJobPayload> | null = null;
  private mediaUpload: Queue<{ downloadId: string }> | null = null;
  private cleanup: Queue<{ kind: "expire-media" | "purge-tokens" }> | null = null;

  isConfigured(): boolean {
    return redis.isConfigured();
  }

  processing(): Queue<MediaJobPayload> {
    if (!this.mediaProcessing) {
      this.mediaProcessing = new Queue<MediaJobPayload>(QUEUE_NAMES.MEDIA_PROCESSING, queueOptions);
    }
    return this.mediaProcessing;
  }

  upload(): Queue<{ downloadId: string }> {
    if (!this.mediaUpload) {
      this.mediaUpload = new Queue(QUEUE_NAMES.MEDIA_UPLOAD, queueOptions);
    }
    return this.mediaUpload;
  }

  cleanupQueue(): Queue<{ kind: "expire-media" | "purge-tokens" }> {
    if (!this.cleanup) {
      this.cleanup = new Queue(QUEUE_NAMES.CLEANUP, queueOptions);
    }
    return this.cleanup;
  }

  /**
   * Enqueue a media processing job with a deterministic id.
   * Returns { enqueued: false } when an identical, still-pending job exists.
   */
  async enqueueMediaJob(job: MediaJobPayload): Promise<{ jobId: string; enqueued: boolean }> {
    const jobId = mediaDedupeKey(job);
    const queue = this.processing();
    const existing = await queue.getJob(jobId);
    if (existing && (await existing.isActive()) === false && (await existing.isFailed()) === false) {
      // Identical job still queued — reuse it.
      return { jobId, enqueued: false };
    }
    await queue.add("process-media", job, {
      jobId,
      attempts: 3,
      backoff: { type: "exponential", delay: 5000 },
    } satisfies JobsOptions);
    return { jobId, enqueued: true };
  }

  async countQueued(): Promise<number> {
    if (!this.isConfigured()) return 0;
    const counts = await this.processing().getJobCounts("waiting", "active", "delayed");
    return (counts.waiting ?? 0) + (counts.active ?? 0) + (counts.delayed ?? 0);
  }

  async cancelJob(jobId: string): Promise<boolean> {
    const job = await this.processing().getJob(jobId);
    if (!job) return false;
    if (await job.isActive()) {
      // Active jobs are removed; the worker observes removal and aborts.
      await job.remove();
      return true;
    }
    await job.remove();
    return true;
  }

  async closeAll(): Promise<void> {
    await Promise.all(
      [this.mediaProcessing, this.mediaUpload, this.cleanup]
        .filter((q): q is Queue => Boolean(q))
        .map((q) => q.close()),
    );
    this.mediaProcessing = null;
    this.mediaUpload = null;
    this.cleanup = null;
  }
}

export const queueManager = new QueueManager();
