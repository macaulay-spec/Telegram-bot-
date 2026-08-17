/**
 * FFmpeg / FFprobe wrappers.
 * The worker NEVER processes media inside Telegram handlers — this module
 * is only used by the media worker processes.
 */

import { spawn } from "node:child_process";
import { env } from "../../config/env.js";
import { logger } from "../../logger.js";

export interface StreamInfo {
  index: number;
  codecType: "video" | "audio" | "subtitle" | "data" | "attachment" | string;
  codecName?: string;
  width?: number;
  height?: number;
  bitRate?: number;
  frameRate?: string;
  durationSeconds?: number;
  language?: string;
  title?: string;
}

export interface ProbeResult {
  format: string;
  durationSeconds: number | null;
  sizeBytes: number | null;
  bitRate: number | null;
  streams: StreamInfo[];
}

export class FfmpegError extends Error {
  constructor(
    message: string,
    public readonly stage: "probe" | "remux" | "transcode" | "not-installed",
  ) {
    super(message);
    this.name = "FfmpegError";
  }
}

function run(
  binary: string,
  args: string[],
  timeoutMs = env.ZST_TIMEOUT_MS * 4,
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString()));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("error", (err) => {
      clearTimeout(timer);
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        reject(new FfmpegError(`${binary} is not installed on this host`, "not-installed"));
      } else {
        reject(err);
      }
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, code: code ?? -1 });
    });
  });
}

/** Inspect a media file with FFprobe (resolution, codecs, streams, …). */
export async function ffprobe(filePath: string): Promise<ProbeResult> {
  const { stdout, stderr, code } = await run(
    env.FFPROBE_PATH,
    [
      "-v",
      "error",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      filePath,
    ],
    60_000,
  );
  if (code !== 0) {
    throw new FfmpegError(`FFprobe failed: ${stderr.slice(0, 500)}`, "probe");
  }
  let parsed: {
    format?: Record<string, unknown>;
    streams?: Record<string, unknown>[];
  };
  try {
    parsed = JSON.parse(stdout) as typeof parsed;
  } catch {
    throw new FfmpegError("FFprobe returned unparseable output", "probe");
  }

  const format = parsed.format ?? {};
  const streams: StreamInfo[] = (parsed.streams ?? []).map((raw, index) => {
    const s = raw as Record<string, unknown>;
    const tags =
      s["tags"] && typeof s["tags"] === "object"
        ? (s["tags"] as Record<string, unknown>)
        : undefined;
    return {
      index: Number(s["index"] ?? index),
      codecType: String(s["codec_type"] ?? "unknown"),
      codecName: s["codec_name"] ? String(s["codec_name"]) : undefined,
      width: typeof s["width"] === "number" ? s["width"] : undefined,
      height: typeof s["height"] === "number" ? s["height"] : undefined,
      bitRate: typeof s["bit_rate"] === "string" ? Number(s["bit_rate"]) : undefined,
      frameRate: s["r_frame_rate"] ? String(s["r_frame_rate"]) : undefined,
      durationSeconds:
        typeof s["duration"] === "string" ? Number(s["duration"]) : undefined,
      language: tags?.["language"] !== undefined ? String(tags["language"]) : undefined,
      title: tags?.["title"] !== undefined ? String(tags["title"]) : undefined,
    };
  });

  return {
    format: String(format["format_name"] ?? "unknown"),
    durationSeconds: typeof format["duration"] === "string" ? Number(format["duration"]) : null,
    sizeBytes: typeof format["size"] === "string" ? Number(format["size"]) : null,
    bitRate: typeof format["bit_rate"] === "string" ? Number(format["bit_rate"]) : null,
    streams,
  };
}

export interface MuxOptions {
  inputPath: string;
  outputPath: string;
  /** external subtitle file to mux as a selectable (soft) track */
  subtitlePath?: string;
  /** ISO-639-2 language tag for the subtitle track, e.g. "eng" */
  subtitleLang?: string;
  /** faststart for progressive playback (default true) */
  faststart?: boolean;
}

/**
 * Remux into MP4 (stream copy) with an optional soft-embedded subtitle track.
 * No re-encoding: quality is preserved exactly. If the source codecs are not
 * MP4-compatible, callers should fall back to transcode().
 */
export async function remuxToMp4(opts: MuxOptions): Promise<void> {
  const args = ["-y", "-i", opts.inputPath];
  if (opts.subtitlePath) {
    args.push("-i", opts.subtitlePath);
  }
  args.push(
    "-map",
    "0:v:0",
    "-map",
    "0:a:0?",
    "-map",
    "1:0",
    "-c",
    "copy",
    "-c:s",
    "mov_text",
  );
  if (opts.subtitleLang) {
    args.push("-metadata:s:s:0", `language=${opts.subtitleLang}`);
  }
  if (opts.faststart !== false) {
    args.push("-movflags", "+faststart");
  }
  args.push(opts.outputPath);

  const { stderr, code } = await run(env.FFMPEG_PATH, args);
  if (code !== 0) {
    throw new FfmpegError(`FFmpeg remux failed: ${stderr.slice(0, 500)}`, "remux");
  }
}

export interface TranscodeOptions {
  inputPath: string;
  outputPath: string;
  /** subtitle file to mux as a soft track (never burned in by default) */
  subtitlePath?: string;
  subtitleLang?: string;
  /** cap resolution, e.g. 1080 — no upscaling */
  maxHeight?: number;
}

/**
 * Transcode (re-encode) when the source cannot be remuxed into MP4.
 * Used sparingly — remuxing is always preferred.
 */
export async function transcodeToMp4(opts: TranscodeOptions): Promise<void> {
  const args = ["-y", "-i", opts.inputPath];
  if (opts.subtitlePath) {
    args.push("-i", opts.subtitlePath);
  }
  args.push("-map", "0:v:0", "-map", "0:a:0?", "-map", "1:0");
  args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "20");
  if (opts.maxHeight) {
    args.push("-vf", `scale='min(${opts.maxHeight},iw)':-2`);
  }
  args.push("-c:a", "aac", "-b:a", "128k");
  if (opts.subtitlePath) {
    args.push("-c:s", "mov_text");
    if (opts.subtitleLang) args.push("-metadata:s:s:0", `language=${opts.subtitleLang}`);
  }
  args.push("-movflags", "+faststart", opts.outputPath);

  const { stderr, code } = await run(env.FFMPEG_PATH, args, 3_600_000);
  if (code !== 0) {
    throw new FfmpegError(`FFmpeg transcode failed: ${stderr.slice(0, 500)}`, "transcode");
  }
}

export function isFfmpegError(err: unknown): err is FfmpegError {
  return err instanceof FfmpegError;
}

export async function checkFfmpegAvailable(): Promise<{ ffmpeg: boolean; ffprobe: boolean }> {
  const ffmpeg = await run(env.FFMPEG_PATH, ["-version"], 10_000)
    .then((r) => r.code === 0)
    .catch(() => false);
  const ffprobe = await run(env.FFPROBE_PATH, ["-version"], 10_000)
    .then((r) => r.code === 0)
    .catch(() => false);
  logger.debug({ ffmpeg, ffprobe }, "FFmpeg availability");
  return { ffmpeg, ffprobe };
}
