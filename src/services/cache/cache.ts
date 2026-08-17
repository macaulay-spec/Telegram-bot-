import { redis } from "./redis.js";

/**
 * Generic Redis TTL cache with JSON values.
 * Falls back to a no-op when Redis is unavailable (never crashes callers).
 */

export async function cacheGet<T>(key: string): Promise<T | null> {
  if (!redis.isConfigured()) return null;
  try {
    const raw = await redis.get().get(`cache:${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function cacheSet<T>(
  key: string,
  value: T,
  ttlSeconds: number,
): Promise<void> {
  if (!redis.isConfigured()) return;
  try {
    await redis.get().set(`cache:${key}`, JSON.stringify(value), "EX", ttlSeconds);
  } catch {
    /* noop */
  }
}

export async function cacheDel(key: string): Promise<void> {
  if (!redis.isConfigured()) return;
  try {
    await redis.get().del(`cache:${key}`);
  } catch {
    /* noop */
  }
}

export async function cacheWrap<T>(
  key: string,
  ttlSeconds: number,
  fn: () => Promise<T>,
): Promise<T> {
  const cached = await cacheGet<T>(key);
  if (cached !== null) return cached;
  const value = await fn();
  await cacheSet(key, value, ttlSeconds);
  return value;
}

export async function clearCache(): Promise<void> {
  if (!redis.isConfigured()) return;
  try {
    const client = redis.get();
    const keys = await client.keys("cache:*");
    if (keys.length > 0) await client.del(...keys);
  } catch {
    /* noop */
  }
}
