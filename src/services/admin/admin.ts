/**
 * Admin system — statistics and control actions.
 * Access is gated by ADMIN_TELEGRAM_IDS in the bot layer; these functions
 * are never exposed to normal users.
 */

import { env } from "../../config/env.js";
import { db } from "../../database/client.js";
import { redis } from "../cache/redis.js";
import { clearCache } from "../cache/cache.js";
import { queueManager } from "../queue/queues.js";
import { jobStats, getJob, updateJobStatus } from "../jobs/jobs.js";
import { purgeExpiredDownloads } from "../downloads/tokens.js";
import { storage } from "../storage/storage.js";

export interface AdminStats {
  users: number;
  searches: number;
  downloads: number;
  activeJobs: number;
  failedJobs: number;
  queueLength: number;
  storageUsageBytes: number;
  maintenanceMode: boolean;
  apiLatencyMs: number | null;
  recentErrors: { at: string; userId: number | null; error: string }[];
}

export async function collectAdminStats(): Promise<AdminStats> {
  const [users, searches, downloads, jobs, errors, queueLength] = await Promise.all([
    db.query<{ count: string }>("SELECT count(*)::int AS count FROM users"),
    db.query<{ count: string }>("SELECT count(*)::int AS count FROM searches"),
    db.query<{ count: string }>("SELECT count(*)::int AS count FROM downloads"),
    jobStats().catch(() => ({ total: 0, byStatus: {} as Record<string, number>, totalBytes: 0 })),
    db.query<{ created_at: string; telegram_user_id: number | null; error: string }>(
      `SELECT created_at, telegram_user_id, error FROM message_logs
        WHERE error IS NOT NULL ORDER BY created_at DESC LIMIT 5`,
    ),
    queueManager.countQueued(),
  ]);

  const activeStatuses = ["QUEUED", "FETCHING", "INSPECTING", "PROCESSING", "EMBEDDING_SUBTITLE", "UPLOADING"];
  const activeJobs = activeStatuses.reduce((sum, status) => sum + (jobs.byStatus[status] ?? 0), 0);

  return {
    users: Number(users?.rows[0]?.["count"] ?? 0),
    searches: Number(searches?.rows[0]?.["count"] ?? 0),
    downloads: Number(downloads?.rows[0]?.["count"] ?? 0),
    activeJobs,
    failedJobs: jobs.byStatus["FAILED"] ?? 0,
    queueLength,
    storageUsageBytes: jobs.totalBytes,
    maintenanceMode: await isMaintenanceMode(),
    apiLatencyMs: await lastZstLatency(),
    recentErrors: (errors?.rows ?? []).map((r) => ({
      at: r["created_at"],
      userId: r["telegram_user_id"],
      error: r["error"],
    })),
  };
}

export async function adminRetryJob(jobId: string): Promise<{ ok: boolean; message: string }> {
  const job = await getJob(jobId);
  if (!job) return { ok: false, message: "Job not found" };
  if (job.status !== "FAILED") return { ok: false, message: `Job is ${job.status}, not FAILED` };
  // Re-enqueue with the same dedupe key: BullMQ will create a fresh attempt.
  const enqueued = await queueManager.processing().add(
    "process-media",
    {
      telegramUserId: job.userId,
      mediaId: job.mediaId,
      mediaType: job.mediaType,
      title: job.title,
      detailPath: null,
      season: job.season,
      episode: job.episode,
      quality: job.quality,
      subtitle: job.subtitle,
      variantUrl: "", // resolved fresh by the worker from ZST
      subtitleUrl: null,
    },
    { jobId: job.dedupeKey },
  );
  await updateJobStatus(jobId, "QUEUED", { error: undefined, progress: 0 });
  return { ok: true, message: `Re-queued as ${enqueued.id}` };
}

export async function adminCancelJob(jobId: string): Promise<{ ok: boolean; message: string }> {
  const job = await getJob(jobId);
  if (!job) return { ok: false, message: "Job not found" };
  const removed = await queueManager.cancelJob(job.dedupeKey).catch(() => false);
  await updateJobStatus(jobId, "CANCELLED");
  return { ok: true, message: removed ? "Job cancelled and removed from the queue" : "Job cancelled" };
}

export async function adminDeleteMedia(jobId: string): Promise<{ ok: boolean; message: string }> {
  const job = await getJob(jobId);
  if (!job) return { ok: false, message: "Job not found" };
  if (job.storageKey) {
    await storage.delete(job.storageKey).catch(() => undefined);
  }
  await updateJobStatus(jobId, "EXPIRED");
  return { ok: true, message: "Stored media deleted" };
}

export async function adminClearCache(): Promise<void> {
  await clearCache();
}

export async function setMaintenanceMode(on: boolean): Promise<void> {
  if (!redis.isConfigured()) {
    env.MAINTENANCE_MODE = on;
    return;
  }
  await redis.get().set("maintenance-mode", on ? "1" : "0");
}

export async function isMaintenanceMode(): Promise<boolean> {
  if (!redis.isConfigured()) return env.MAINTENANCE_MODE;
  const value = await redis.get().get("maintenance-mode").catch(() => null);
  if (value === null) return env.MAINTENANCE_MODE;
  return value === "1";
}

export async function adminPurgeExpired(): Promise<number> {
  return purgeExpiredDownloads();
}

/** Record ZST latency for the admin dashboard (Redis, 60s TTL). */
export async function recordZstLatency(ms: number): Promise<void> {
  if (!redis.isConfigured()) return;
  await redis.get().set("stats:zst-latency", String(ms), "EX", 60).catch(() => undefined);
}

export async function lastZstLatency(): Promise<number | null> {
  if (!redis.isConfigured()) return null;
  const raw = await redis.get().get("stats:zst-latency").catch(() => null);
  return raw === null ? null : Number(raw);
}

export async function getRecentErrors(limit = 10): Promise<{ at: string; userId: number | null; error: string }[]> {
  const result = await db.query<{ created_at: string; telegram_user_id: number | null; error: string }>(
    `SELECT created_at, telegram_user_id, error FROM message_logs
      WHERE error IS NOT NULL ORDER BY created_at DESC LIMIT $1`,
    [limit],
  );
  return (result?.rows ?? []).map((r) => ({
    at: r["created_at"],
    userId: r["telegram_user_id"],
    error: r["error"],
  }));
}
