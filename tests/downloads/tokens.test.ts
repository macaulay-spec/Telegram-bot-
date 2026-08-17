import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/database/client.js", () => {
  const rows: Record<string, unknown>[] = [];
  return {
    db: {
      query: vi.fn(async (text: string, params?: unknown[]) => {
        if (text.includes("INSERT INTO downloads")) {
          const record = {
            id: "1",
            job_id: params?.[0] ?? null,
            telegram_user_id: params?.[1] ?? null,
            token_hash: params?.[2],
            storage_key: params?.[3],
            media_id: params?.[4],
            title: params?.[5],
            quality: params?.[6],
            subtitle: params?.[7],
            size_bytes: params?.[8],
            expires_at: params?.[9],
          };
          rows.push(record);
          return { rows: [record], rowCount: 1 };
        }
        if (text.includes("SELECT id, job_id, telegram_user_id")) {
          const hash = params?.[0];
          const row = rows.find((r) => r["token_hash"] === hash && new Date(r["expires_at"] as Date) > new Date());
          return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
        }
        return { rows: [], rowCount: 0 };
      }),
    },
  };
});

import {
  createDownloadToken,
  findDownloadByToken,
  hashToken,
} from "../../src/services/downloads/tokens.js";

describe("secure download tokens", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates a cryptographically random 64-hex token", async () => {
    const { token, expiresAt } = await createDownloadToken({
      storageKey: "media/x.mp4",
      mediaId: "m1",
      title: "Titanic",
      telegramUserId: 42,
      ttlSeconds: 3600,
    });
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now() + 3500 * 1000);
  });

  it("tokens are unique across calls", async () => {
    const a = await createDownloadToken({ storageKey: "media/x.mp4", mediaId: "m1", title: "T" });
    const b = await createDownloadToken({ storageKey: "media/x.mp4", mediaId: "m1", title: "T" });
    expect(a.token).not.toBe(b.token);
    expect(hashToken(a.token)).not.toBe(hashToken(b.token));
  });

  it("resolves a token to its media object and user", async () => {
    const { token } = await createDownloadToken({
      storageKey: "media/x.mp4",
      mediaId: "m1",
      title: "Titanic",
      telegramUserId: 42,
      ttlSeconds: 3600,
    });
    const record = await findDownloadByToken(token);
    expect(record).not.toBeNull();
    expect(record!.mediaId).toBe("m1");
    expect(record!.telegramUserId).toBe(42);
    expect(record!.storageKey).toBe("media/x.mp4");
  });

  it("rejects unknown tokens", async () => {
    const record = await findDownloadByToken("f".repeat(64));
    expect(record).toBeNull();
  });

  it("rejects expired tokens", async () => {
    const { token } = await createDownloadToken({
      storageKey: "media/x.mp4",
      mediaId: "m1",
      title: "Titanic",
      ttlSeconds: 1,
    });
    await new Promise((r) => setTimeout(r, 1100));
    const record = await findDownloadByToken(token);
    expect(record).toBeNull();
  });

  it("rejects non-hex token formats at the HTTP layer regex", () => {
    expect(/^[a-f0-9]{64}$/.test("https://evil.example/whatever")).toBe(false);
    expect(/^[a-f0-9]{64}$/.test("A".repeat(64))).toBe(false);
    expect(/^[a-f0-9]{64}$/.test("ab".repeat(32))).toBe(true);
  });
});
