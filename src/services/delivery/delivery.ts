/**
 * Delivery decisions for finished media:
 *  - if the file fits within Telegram's Bot API limit → send the file directly
 *  - otherwise → generate a secure, expiring download token served by
 *    GET /download/:token (never a raw storage URL, never raw credentials)
 */

import { env } from "../../config/env.js";
import { createDownloadToken } from "../downloads/tokens.js";
import { logger } from "../../logger.js";

export interface DeliveryResult {
  method: "telegram" | "secure-url";
  sizeBytes: number;
  token?: string;
  expiresAt?: Date;
  downloadUrl?: string;
}

export function decideDelivery(sizeBytes: number): "telegram" | "secure-url" {
  return sizeBytes <= env.MAX_TELEGRAM_FILE_BYTES ? "telegram" : "secure-url";
}

export async function prepareDelivery(input: {
  jobId: string;
  telegramUserId: number;
  storageKey: string;
  mediaId: string;
  title: string;
  quality: string;
  subtitle: string;
  sizeBytes: number;
  publicBaseUrl?: string;
}): Promise<DeliveryResult> {
  const method = decideDelivery(input.sizeBytes);
  if (method === "telegram") {
    return { method, sizeBytes: input.sizeBytes };
  }
  const { token, expiresAt } = await createDownloadToken({
    jobId: input.jobId,
    telegramUserId: input.telegramUserId,
    storageKey: input.storageKey,
    mediaId: input.mediaId,
    title: input.title,
    quality: input.quality,
    subtitle: input.subtitle,
    sizeBytes: input.sizeBytes,
  });
  const base = (input.publicBaseUrl ?? env.STORAGE_PUBLIC_BASE_URL ?? "").replace(/\/+$/, "");
  const host = base || `http://localhost:${env.PORT}`;
  const downloadUrl = `${host}/download/${token}`;
  logger.info(
    { jobId: input.jobId, method, size: input.sizeBytes },
    "Delivery prepared",
  );
  return { method, sizeBytes: input.sizeBytes, token, expiresAt, downloadUrl };
}
