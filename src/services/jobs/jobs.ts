/**
 * Media job persistence (PostgreSQL).
 * BullMQ is the execution engine; this table is the source of truth for
 * what users see in "/mydownloads" and the admin panel.
 */

import { randomUUID } from "node:crypto";
import { db } from "../../database/client.js";
import type { JobStatus } from "../media/processor.js";

export interface MediaJobRecord {
  id: string;
  userId: number;
  mediaId: string;
  mediaType: "movie" | "series";
  title: string;
  season: number | null;
  episode: number | null;
  quality: string;
  subtitle: string;
  status: JobStatus;
  dedupeKey: string;
  error: string | null;
  progress: number;
  sizeBytes: number | null;
  storageKey: string | null;
  createdAt: Date;
  finishedAt: Date | null;
}

const JOB_COLUMNS = `id, user_id, media_id, media_type, title, season, episode,
                     quality, subtitle, status, dedupe_key, error, progress,
                     size_bytes, storage_key, created_at, finished_at`;

function mapRow(row: Record<string, unknown>): MediaJobRecord {
  return {
    id: String(row["id"]),
    userId: Number(row["user_id"]),
    mediaId: String(row["media_id"]),
    mediaType: row["media_type"] as "movie" | "series",
    title: String(row["title"]),
    season: row["season"] == null ? null : Number(row["season"]),
    episode: row["episode"] == null ? null : Number(row["episode"]),
    quality: String(row["quality"] ?? ""),
    subtitle: String(row["subtitle"] ?? ""),
    status: row["status"] as JobStatus,
    dedupeKey: String(row["dedupe_key"]),
    error: row["error"] == null ? null : String(row["error"]),
    progress: Number(row["progress"] ?? 0),
    sizeBytes: row["size_bytes"] == null ? null : Number(row["size_bytes"]),
    storageKey: row["storage_key"] == null ? null : String(row["storage_key"]),
    createdAt: new Date(String(row["created_at"])),
    finishedAt: row["finished_at"] == null ? null : new Date(String(row["finished_at"])),
  };
}

export interface CreateJobInput {
  telegramUserId: number;
  mediaId: string;
  mediaType: "movie" | "series";
  title: string;
  season: number | null;
  episode: number | null;
  quality: string;
  subtitle: string;
  dedupeKey: string;
}

export async function createJobRecord(input: CreateJobInput): Promise<string> {
  const id = randomUUID();
  const result = await db.query(
    `INSERT INTO media_jobs
       (id, user_id, media_id, media_type, title, season, episode, quality,
        subtitle, status, dedupe_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'QUEUED', $10)
     RETURNING id`,
    [
      id,
      input.telegramUserId,
      input.mediaId,
      input.mediaType,
      input.title,
      input.season,
      input.episode,
      input.quality,
      input.subtitle,
      input.dedupeKey,
    ],
    { required: true },
  );
  return String(result!.rows[0]!["id"]);
}

export async function updateJobStatus(
  id: string,
  status: JobStatus,
  extra: { error?: string; progress?: number; sizeBytes?: number; storageKey?: string } = {},
): Promise<void> {
  const sets: string[] = ["status = $2"];
  const params: unknown[] = [id, status];
  if (extra.error !== undefined) {
    params.push(extra.error);
    sets.push(`error = $${params.length}`);
  }
  if (extra.progress !== undefined) {
    params.push(extra.progress);
    sets.push(`progress = $${params.length}`);
  }
  if (extra.sizeBytes !== undefined) {
    params.push(extra.sizeBytes);
    sets.push(`size_bytes = $${params.length}`);
  }
  if (extra.storageKey !== undefined) {
    params.push(extra.storageKey);
    sets.push(`storage_key = $${params.length}`);
  }
  if (status === "READY" || status === "FAILED" || status === "CANCELLED" || status === "EXPIRED") {
    sets.push("finished_at = now()");
  }
  await db.query(`UPDATE media_jobs SET ${sets.join(", ")} WHERE id = $1`, params);
}

export async function getJob(id: string): Promise<MediaJobRecord | null> {
  const result = await db.query<Record<string, unknown>>(
    `SELECT ${JOB_COLUMNS} FROM media_jobs WHERE id = $1`,
    [id],
  );
  const row = result?.rows[0];
  return row ? mapRow(row) : null;
}

export async function getJobByDedupeKey(dedupeKey: string): Promise<MediaJobRecord | null> {
  const result = await db.query<Record<string, unknown>>(
    `SELECT ${JOB_COLUMNS} FROM media_jobs WHERE dedupe_key = $1
      ORDER BY created_at DESC LIMIT 1`,
    [dedupeKey],
  );
  const row = result?.rows[0];
  return row ? mapRow(row) : null;
}

export async function listJobsForUser(telegramUserId: number, limit = 10): Promise<MediaJobRecord[]> {
  const result = await db.query<Record<string, unknown>>(
    `SELECT ${JOB_COLUMNS} FROM media_jobs WHERE user_id = $1
      ORDER BY created_at DESC LIMIT $2`,
    [telegramUserId, limit],
  );
  return (result?.rows ?? []).map(mapRow);
}

export async function countActiveJobsForUser(telegramUserId: number): Promise<number> {
  const result = await db.query<{ count: string }>(
    `SELECT count(*)::int AS count FROM media_jobs
      WHERE user_id = $1 AND status NOT IN ('READY','FAILED','EXPIRED','CANCELLED')`,
    [telegramUserId],
  );
  return Number(result?.rows[0]?.["count"] ?? 0);
}

export async function expireOldMedia(olderThanSeconds: number): Promise<number> {
  const result = await db.query(
    `UPDATE media_jobs
        SET status = 'EXPIRED', finished_at = now()
      WHERE status = 'READY'
        AND created_at < now() - ($1 || ' seconds')::interval`,
    [olderThanSeconds],
  );
  return result?.rowCount ?? 0;
}

export interface JobStats {
  total: number;
  byStatus: Record<string, number>;
  totalBytes: number;
}

export async function jobStats(): Promise<JobStats> {
  const result = await db.query<{ status: string; count: string; bytes: string }>(
    `SELECT status, count(*) AS count, coalesce(sum(size_bytes), 0) AS bytes
       FROM media_jobs GROUP BY status`,
  );
  const byStatus: Record<string, number> = {};
  let totalBytes = 0;
  for (const row of result?.rows ?? []) {
    byStatus[row["status"]] = Number(row["count"]);
    totalBytes += Number(row["bytes"]);
  }
  const total = Object.values(byStatus).reduce((a, b) => a + b, 0);
  return { total, byStatus, totalBytes };
}
