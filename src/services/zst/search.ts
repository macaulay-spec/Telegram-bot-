/**
 * Search service — ZST search with short-TTL caching and honest errors.
 */

import { cacheWrap } from "../cache/cache.js";
import { zstApi } from "./api.js";
import { ZstError } from "./types.js";
import type { MediaType, SearchPage } from "./types.js";

export async function searchMedia(
  query: string,
  opts: { page?: number; perPage?: number; type?: MediaType } = {},
): Promise<SearchPage> {
  const page = opts.page ?? 1;
  const key = `zst:search:${opts.type ?? "all"}:${query.toLowerCase().trim()}:${page}`;
  try {
    return await cacheWrap(key, 300, () => zstApi.search(query, opts));
  } catch (err) {
    if (err instanceof ZstError) {
      if (err.code === "NOT_FOUND") return { items: [], page, totalPages: 0, totalCount: 0, hasMore: false, nextPage: null };
      throw err;
    }
    throw new ZstError("Movie service is temporarily unavailable", "UNAVAILABLE", true);
  }
}
