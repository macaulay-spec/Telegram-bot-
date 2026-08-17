/**
 * Trending service — short-TTL cached.
 */

import { cacheWrap } from "../cache/cache.js";
import { zstApi } from "./api.js";
import { ZstError } from "./types.js";
import type { TrendingPage } from "./types.js";

export async function getTrending(page = 1): Promise<TrendingPage> {
  try {
    return await cacheWrap(`zst:trending:${page}`, 300, () => zstApi.trending(page));
  } catch (err) {
    if (err instanceof ZstError) throw err;
    throw new ZstError("Movie service is temporarily unavailable", "UNAVAILABLE", true);
  }
}
