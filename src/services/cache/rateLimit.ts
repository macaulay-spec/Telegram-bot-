import { env } from "../../config/env.js";
import { redis } from "./redis.js";

/**
 * Redis-backed fixed-window rate limiting.
 * Used for Telegram interactions, the ZST API and the download endpoint.
 *
 * When Redis is unavailable the limiter fails OPEN (allows the request)
 * but logs — availability of the bot matters more than strict limiting,
 * and the ZST adapter enforces its own pacing regardless.
 */

export interface RateLimitRule {
  /** unique scope name, e.g. "search" */
  name: string;
  /** window length in seconds */
  windowSeconds: number;
  /** max requests within the window */
  limit: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export async function checkRateLimit(
  scope: string,
  rule: RateLimitRule,
): Promise<RateLimitResult> {
  if (!redis.isConfigured()) return { allowed: true, remaining: rule.limit, retryAfterSeconds: 0 };
  const key = `rl:${rule.name}:${scope}:${Math.floor(Date.now() / 1000 / rule.windowSeconds)}`;
  try {
    const client = redis.get();
    const count = await client.incr(key);
    if (count === 1) {
      await client.expire(key, rule.windowSeconds + 1);
    }
    const remaining = Math.max(0, rule.limit - count);
    return {
      allowed: count <= rule.limit,
      remaining,
      retryAfterSeconds: count > rule.limit ? rule.windowSeconds : 0,
    };
  } catch {
    return { allowed: true, remaining: rule.limit, retryAfterSeconds: 0 };
  }
}

export const searchRules = {
  perMinute: {
    name: "search-min",
    windowSeconds: 60,
    limit: env.SEARCH_PER_MINUTE,
  } satisfies RateLimitRule,
  perHour: {
    name: "search-hour",
    windowSeconds: 3600,
    limit: env.SEARCH_PER_HOUR,
  } satisfies RateLimitRule,
} as const;

export const downloadEndpointRule: RateLimitRule = {
  name: "download-endpoint",
  windowSeconds: 60,
  limit: env.DOWNLOAD_ENDPOINT_PER_MINUTE,
};

export const activeJobsRule = (telegramUserId: number): RateLimitRule => ({
  name: "active-jobs",
  windowSeconds: 24 * 3600,
  limit: env.MAX_USER_ACTIVE_JOBS,
});

/** Count active (non-terminal) media jobs for a user. */
export async function countActiveJobs(telegramUserId: number): Promise<number> {
  if (!redis.isConfigured()) return 0;
  try {
    const key = `active-jobs:${telegramUserId}`;
    return await redis.get().scard(key);
  } catch {
    return 0;
  }
}

export async function trackActiveJob(telegramUserId: number, jobId: string): Promise<void> {
  if (!redis.isConfigured()) return;
  try {
    const key = `active-jobs:${telegramUserId}`;
    await redis.get().sadd(key, jobId);
    await redis.get().expire(key, 24 * 3600);
  } catch {
    /* noop */
  }
}

export async function untrackActiveJob(telegramUserId: number, jobId: string): Promise<void> {
  if (!redis.isConfigured()) return;
  try {
    await redis.get().srem(`active-jobs:${telegramUserId}`, jobId);
  } catch {
    /* noop */
  }
}
