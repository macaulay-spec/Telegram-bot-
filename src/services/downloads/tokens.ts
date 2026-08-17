/**
 * Secure download tokens.
 *
 * GET /download/:token requirements (from the spec):
 *  - cryptographically random
 *  - expiring
 *  - associated with a specific media object (never arbitrary URLs)
 *  - optional Telegram-user association
 *  - rate-limited by the HTTP layer
 *
 * Only the SHA-256 hash of a token is stored; the raw token is shown to the
 * user exactly once. An expired/unknown token can never resolve to anything.
 */

import { createHash, randomBytes } from "node:crypto";
import { env } from "../../config/env.js";
import { db } from "../../database/client.js";

export interface DownloadRecord {
  id: string;
  jobId: string | null;
  telegramUserId: number | null;
  storageKey: string;
  mediaId: string;
  title: string;
  quality: string;
  subtitle: string;
  sizeBytes: number | null;
  expiresAt: Date;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function generateToken(): string {
  return randomBytes(32).toString("hex");
}

export interface CreateTokenInput {
  jobId?: string | null;
  telegramUserId?: number | null;
  storageKey: string;
  mediaId: string;
  title: string;
  quality?: string;
  subtitle?: string;
  sizeBytes?: number | null;
  ttlSeconds?: number;
}

export async function createDownloadToken(input: CreateTokenInput): Promise<{
  token: string;
  expiresAt: Date;
}> {
  const token = generateToken();
  const ttl = input.ttlSeconds ?? env.DOWNLOAD_TOKEN_TTL;
  const expiresAt = new Date(Date.now() + ttl * 1000);
  await db.query(
    `INSERT INTO downloads
       (job_id, telegram_user_id, token_hash, storage_key, media_id, title,
        quality, subtitle, size_bytes, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      input.jobId ?? null,
      input.telegramUserId ?? null,
      hashToken(token),
      input.storageKey,
      input.mediaId,
      input.title,
      input.quality ?? "",
      input.subtitle ?? "",
      input.sizeBytes ?? null,
      expiresAt,
    ],
    { required: true },
  );
  return { token, expiresAt };
}

export async function findDownloadByToken(token: string): Promise<DownloadRecord | null> {
  const result = await db.query<{
    id: string;
    job_id: string | null;
    telegram_user_id: number | null;
    storage_key: string;
    media_id: string;
    title: string;
    quality: string;
    subtitle: string;
    size_bytes: number | null;
    expires_at: Date;
  }>(
    `SELECT id, job_id, telegram_user_id, storage_key, media_id, title,
            quality, subtitle, size_bytes, expires_at
       FROM downloads
      WHERE token_hash = $1 AND expires_at > now()`,
    [hashToken(token)],
  );
  const row = result?.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    jobId: row.job_id,
    telegramUserId: row.telegram_user_id,
    storageKey: row.storage_key,
    mediaId: row.media_id,
    title: row.title,
    quality: row.quality,
    subtitle: row.subtitle,
    sizeBytes: row.size_bytes,
    expiresAt: new Date(row.expires_at),
  };
}

export async function touchDownload(id: string): Promise<void> {
  await db.query("UPDATE downloads SET last_accessed_at = now() WHERE id = $1", [id]);
}

/** Purge expired download tokens. */
export async function purgeExpiredDownloads(): Promise<number> {
  const result = await db.query("DELETE FROM downloads WHERE expires_at < now()");
  return result?.rowCount ?? 0;
}
