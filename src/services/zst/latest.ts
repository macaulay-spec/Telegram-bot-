/**
 * Latest content service — short-TTL cached.
 */

import { cacheWrap } from "../cache/cache.js";
import { zstApi } from "./api.js";
import { ZstError } from "./types.js";
import type { TrendingPage } from "./types.js";

export async function getLatest(page = 1): Promise<TrendingPage> {
  try {
    return await cacheWrap(`zst:latest:${page}`, 300, () => zstApi.latest(page));
  } catch (err) {
    if (err instanceof ZstError) throw err;
    throw new ZstError("Movie service is temporarily unavailable", "UNAVAILABLE", true);
  }
}
