/**
 * Media processing pipeline (runs ONLY inside the media worker).
 *
 * Flow (spec §20):
 *   resolve authorized ZST media → retrieve permitted source →
 *   FFprobe → inspect streams → find English subtitle →
 *   embed/remux subtitle (soft track, never burned in) →
 *   optional permitted optimization → final MP4 →
 *   upload to object storage → secure temporary URL → deliver result.
 *
 * Policy (spec §3): only authorized media URLs returned by ZST are ever
 * fetched. No DRM/circumvention, no CDN bypass, no arbitrary proxying.
 * Temporary signed URLs are respected and regenerated per job run.
 */

import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Readable, Transform } from "node:stream";
import { env } from "../../config/env.js";
import { logger } from "../../logger.js";
import { storage } from "../storage/storage.js";
import type { MediaJobPayload } from "../queue/queues.js";
import { ffprobe, remuxToMp4, transcodeToMp4, checkFfmpegAvailable } from "./ffmpeg.js";
import type { ProbeResult } from "./ffmpeg.js";

export type JobStatus =
  | "QUEUED"
  | "FETCHING"
  | "INSPECTING"
  | "PROCESSING"
  | "EMBEDDING_SUBTITLE"
  | "UPLOADING"
  | "READY"
  | "FAILED"
  | "EXPIRED"
  | "CANCELLED";

export interface ProcessResult {
  status: Extract<JobStatus, "READY">;
  storageKey: string;
  sizeBytes: number;
  subtitleEmbedded: boolean;
  probe: ProbeResult;
  localFinalPath: string;
  /** temp directory — the caller cleans it up (or hands it to the upload queue) */
  workDir: string;
}

export interface ProcessorCallbacks {
  onProgress: (status: JobStatus, progress: number, message?: string) => Promise<void>;
  onError: (error: string) => Promise<void>;
}

const MAX_SOURCE_BYTES = 10 * 1024 * 1024 * 1024; // 10 GiB guard on source fetch

async function downloadToFile(url: string, target: string): Promise<void> {
  // Only http(s) URLs ever allowed — nothing else.
  const parsed = new URL(url);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Refusing to fetch a non-http(s) media URL");
  }
  const response = await fetch(url, {
    headers: { "user-agent": "moviebox-telegram-bot/1.0" },
    signal: AbortSignal.timeout(env.ZST_TIMEOUT_MS * 20),
    redirect: "follow",
  });
  if (!response.ok || !response.body) {
    throw new Error(`Authorized media URL returned HTTP ${response.status}`);
  }
  const contentLength = Number(response.headers.get("content-length") ?? "0");
  if (contentLength > MAX_SOURCE_BYTES) {
    throw new Error("Source file exceeds the maximum allowed size");
  }
  let bytes = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      bytes += chunk.length;
      if (bytes > MAX_SOURCE_BYTES) {
        cb(new Error("Source file exceeds the maximum allowed size"));
        return;
      }
      cb(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body as never), counter, createWriteStream(target));
}

async function fetchSubtitle(url: string, target: string): Promise<void> {
  await downloadToFile(url, target);
}

export async function processMedia(
  job: MediaJobPayload,
  callbacks: ProcessorCallbacks,
  workDir: string,
): Promise<ProcessResult> {
  const { onProgress, onError } = callbacks;
  const jobDir = path.join(workDir, job.mediaId.slice(0, 24).replaceAll("/", "_"));
  await mkdir(jobDir, { recursive: true });
  const sourcePath = path.join(jobDir, "source.bin");
  const subtitlePath = job.subtitleUrl ? path.join(jobDir, "subtitle.srt") : null;
  const finalPath = path.join(jobDir, `final.${env.OUTPUT_CONTAINER}`);

  try {
    // 1. FETCHING — fresh authorized URL captured at enqueue time.
    await onProgress("FETCHING", 10, "Fetching authorized media…");
    await downloadToFile(job.variantUrl, sourcePath);
    if (subtitlePath && job.subtitleUrl) {
      await fetchSubtitle(job.subtitleUrl, subtitlePath);
    }

    // 2. INSPECTING — FFprobe before any processing.
    await onProgress("INSPECTING", 30, "Inspecting streams…");
    const probe = await ffprobe(sourcePath);
    logger.info(
      { mediaId: job.mediaId, format: probe.format, streams: probe.streams.length },
      "Media probed",
    );

    // 3. PROCESSING / EMBEDDING_SUBTITLE — remux preferred, transcode only if needed.
    const hasVideo = probe.streams.some((s) => s.codecType === "video");
    if (!hasVideo) {
      throw new Error("Source has no video stream");
    }

    const mp4Compatible =
      probe.format.includes("mp4") ||
      (probe.streams.every((s) => s.codecType !== "video" || s.codecName === "h264")) &&
        probe.streams.every((s) => s.codecType !== "audio" || ["aac", "mp3", "ac3", "eac3"].includes(s.codecName ?? ""));

    const subtitleEmbedded = Boolean(subtitlePath);
    if (subtitleEmbedded) {
      await onProgress("EMBEDDING_SUBTITLE", 60, "Embedding subtitle track…");
    } else {
      await onProgress("PROCESSING", 60, "Preparing final file…");
    }

    try {
      if (mp4Compatible) {
        await remuxToMp4({
          inputPath: sourcePath,
          outputPath: finalPath,
          subtitlePath: subtitlePath ?? undefined,
          subtitleLang: "eng",
        });
      } else {
        await transcodeToMp4({
          inputPath: sourcePath,
          outputPath: finalPath,
          subtitlePath: subtitlePath ?? undefined,
          subtitleLang: "eng",
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (subtitlePath && !mp4Compatible) {
        // Retry once without the subtitle track if muxing with it failed.
        logger.warn({ err: message }, "Mux with subtitle failed — retrying without");
        await transcodeToMp4({ inputPath: sourcePath, outputPath: finalPath });
      } else {
        throw err;
      }
    }

    // 4. UPLOADING — performed by the worker (so failures can be retried
    //    through the dedicated media-upload queue).
    await onProgress("UPLOADING", 90, "Uploading…");
    const { stat } = await import("node:fs/promises");
    const st = await stat(finalPath);
    const storageKey = storage.keyFor({
      mediaId: job.mediaId,
      quality: job.quality,
      subtitle: job.subtitle,
      ext: env.OUTPUT_CONTAINER,
    });

    return {
      status: "READY",
      storageKey,
      sizeBytes: st.size,
      subtitleEmbedded,
      probe,
      localFinalPath: finalPath,
      workDir: jobDir,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error({ err: message, mediaId: job.mediaId }, "Media processing failed");
    await onError(message);
    // Cleanup on failure — nothing to hand off.
    await rm(jobDir, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }
}

/** Verify the host has FFmpeg/FFprobe before claiming processing works. */
export async function ffmpegAvailability(): Promise<{ ffmpeg: boolean; ffprobe: boolean }> {
  return checkFfmpegAvailable();
}
