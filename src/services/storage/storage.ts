/**
 * Object storage abstraction.
 *
 * Drivers:
 *  - s3    — S3-compatible object storage (Cloudflare R2 preferred, MinIO, AWS S3)
 *  - local — filesystem driver for development
 *
 * The application NEVER exposes raw storage credentials — it only hands
 * out short-lived presigned URLs or, in local mode, token-guarded downloads
 * served by the /download/:token endpoint.
 */

import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { GetObjectCommand, PutObjectCommand, DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../../config/env.js";
import { logger } from "../../logger.js";

export interface StoredObject {
  storageKey: string;
  sizeBytes: number;
}

export interface StorageDriver {
  readonly name: "s3" | "local";
  put(storageKey: string, localFilePath: string, contentType?: string): Promise<StoredObject>;
  /** presigned / temporary URL valid for ttlSeconds */
  temporaryUrl(storageKey: string, ttlSeconds: number): Promise<string>;
  delete(storageKey: string): Promise<void>;
  readToFile(storageKey: string, localFilePath: string): Promise<void>;
}

// ---------------------------------------------------------------- local ----

class LocalStorageDriver implements StorageDriver {
  readonly name = "local" as const;
  private root = path.resolve(env.STORAGE_LOCAL_DIR);

  private fullPath(storageKey: string): string {
    const safe = storageKey.replaceAll("..", "_");
    return path.join(this.root, safe);
  }

  async put(storageKey: string, localFilePath: string, _contentType?: string): Promise<StoredObject> {
    const target = this.fullPath(storageKey);
    await mkdir(path.dirname(target), { recursive: true });
    // Copy (not move) so callers control their temp files.
    const { copyFile, stat } = await import("node:fs/promises");
    await copyFile(localFilePath, target);
    const st = await stat(target);
    return { storageKey, sizeBytes: st.size };
  }

  async temporaryUrl(storageKey: string, ttlSeconds: number): Promise<string> {
    // Local driver has no presigning; downloads go through /download/:token
    // which streams from this driver. The token carries the TTL.
    void ttlSeconds;
    return `local://${storageKey}`;
  }

  async delete(storageKey: string): Promise<void> {
    await rm(this.fullPath(storageKey), { force: true });
  }

  async readToFile(storageKey: string, localFilePath: string): Promise<void> {
    const { copyFile } = await import("node:fs/promises");
    await copyFile(this.fullPath(storageKey), localFilePath);
  }

  async openStream(storageKey: string): Promise<{ stream: NodeJS.ReadableStream; size: number }> {
    const file = this.fullPath(storageKey);
    const st = await stat(file);
    return { stream: createReadStream(file), size: st.size };
  }
}

// ------------------------------------------------------------------- s3 ----

class S3StorageDriver implements StorageDriver {
  readonly name = "s3" as const;
  private client: S3Client;

  constructor() {
    if (!env.STORAGE_BUCKET) {
      throw new Error("STORAGE_BUCKET is required when STORAGE_DRIVER=s3");
    }
    this.client = new S3Client({
      region: env.STORAGE_REGION || "auto",
      endpoint: env.STORAGE_ENDPOINT || undefined,
      forcePathStyle: true,
      credentials: {
        accessKeyId: env.STORAGE_ACCESS_KEY_ID || "",
        secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY || "",
      },
    });
  }

  async put(storageKey: string, localFilePath: string, contentType?: string): Promise<StoredObject> {
    const body = createReadStream(localFilePath);
    await this.client.send(
      new PutObjectCommand({
        Bucket: env.STORAGE_BUCKET,
        Key: storageKey,
        Body: body,
        ContentType: contentType,
      }),
    );
    const st = await stat(localFilePath);
    return { storageKey, sizeBytes: st.size };
  }

  async temporaryUrl(storageKey: string, ttlSeconds: number): Promise<string> {
    const command = new GetObjectCommand({ Bucket: env.STORAGE_BUCKET, Key: storageKey });
    return getSignedUrl(this.client, command, { expiresIn: ttlSeconds });
  }

  async delete(storageKey: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: env.STORAGE_BUCKET, Key: storageKey }));
  }

  async readToFile(storageKey: string, localFilePath: string): Promise<void> {
    const response = await this.client.send(
      new GetObjectCommand({ Bucket: env.STORAGE_BUCKET, Key: storageKey }),
    );
    const stream = response.Body as NodeJS.ReadableStream;
    await new Promise<void>((resolve, reject) => {
      const out = createWriteStream(localFilePath);
      stream.pipe(out);
      out.on("finish", () => resolve());
      out.on("error", reject);
      stream.on("error", reject);
    });
  }
}

// -------------------------------------------------------------- manager ----

export class StorageManager {
  private driver: StorageDriver | null = null;

  isConfigured(): boolean {
    return env.STORAGE_DRIVER === "local" || Boolean(env.STORAGE_ENDPOINT && env.STORAGE_BUCKET);
  }

  get(): StorageDriver {
    if (!this.driver) {
      this.driver = env.STORAGE_DRIVER === "s3" ? new S3StorageDriver() : new LocalStorageDriver();
      logger.info({ driver: this.driver.name }, "Storage driver initialized");
    }
    return this.driver;
  }

  /** Deterministic, collision-resistant object key for processed media. */
  keyFor(opts: { mediaId: string; quality: string; subtitle: string; ext: string }): string {
    const stamp = new Date().toISOString().slice(0, 10);
    return `media/${stamp}/${opts.mediaId}-${opts.quality || "default"}-${opts.subtitle || "nosub"}-${randomUUID().slice(0, 8)}.${opts.ext}`;
  }

  async put(storageKey: string, localFilePath: string, contentType?: string): Promise<StoredObject> {
    return this.get().put(storageKey, localFilePath, contentType);
  }

  async temporaryUrl(storageKey: string, ttlSeconds: number): Promise<string> {
    return this.get().temporaryUrl(storageKey, ttlSeconds);
  }

  async delete(storageKey: string): Promise<void> {
    return this.get().delete(storageKey);
  }

  async readToFile(storageKey: string, localFilePath: string): Promise<void> {
    return this.get().readToFile(storageKey, localFilePath);
  }

  /** Stream a stored object (local driver only; used by /download/:token). */
  async openStream(storageKey: string): Promise<{ stream: NodeJS.ReadableStream; size: number } | null> {
    const driver = this.get();
    if (driver instanceof LocalStorageDriver) return driver.openStream(storageKey);
    // For S3 we redirect to a freshly presigned URL.
    return null;
  }

  async health(): Promise<"connected" | "disconnected"> {
    if (!this.isConfigured()) return "disconnected";
    try {
      const driver = this.get();
      if (driver instanceof LocalStorageDriver) {
        await mkdir(path.resolve(env.STORAGE_LOCAL_DIR), { recursive: true });
      }
      return "connected";
    } catch {
      return "disconnected";
    }
  }
}

export const storage = new StorageManager();

/** Read a small JSON file (used by tests / config). */
export async function readJsonFile(filePath: string): Promise<unknown> {
  return JSON.parse(await readFile(filePath, "utf8"));
}
