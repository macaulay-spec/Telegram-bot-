import { beforeEach, describe, expect, it, vi } from "vitest";

// Stable fake Redis client so individual method mocks stick.
const fakeClient = {
  incr: vi.fn(async () => 1),
  expire: vi.fn(async () => 1),
  scard: vi.fn(async () => 2),
  sadd: vi.fn(async () => 1),
  srem: vi.fn(async () => 1),
};

vi.mock("../../src/services/cache/redis.js", () => ({
  redis: {
    isConfigured: () => true,
    get: () => fakeClient,
  },
}));

import {
  checkRateLimit,
  countActiveJobs,
  trackActiveJob,
  untrackActiveJob,
} from "../../src/services/cache/rateLimit.js";

describe("rate limiting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("allows requests under the limit", async () => {
    fakeClient.incr.mockResolvedValueOnce(1);
    const result = await checkRateLimit("user:1", { name: "test", windowSeconds: 60, limit: 5 });
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(4);
  });

  it("denies requests at the limit boundary", async () => {
    fakeClient.incr.mockResolvedValueOnce(6);
    const result = await checkRateLimit("user:1", { name: "test", windowSeconds: 60, limit: 5 });
    expect(result.allowed).toBe(false);
    expect(result.retryAfterSeconds).toBe(60);
  });

  it("counts and tracks active jobs", async () => {
    fakeClient.scard.mockResolvedValueOnce(2);
    expect(await countActiveJobs(42)).toBe(2);
    await trackActiveJob(42, "job-1");
    await untrackActiveJob(42, "job-1");
    expect(fakeClient.sadd).toHaveBeenCalled();
    expect(fakeClient.srem).toHaveBeenCalled();
  });
});
