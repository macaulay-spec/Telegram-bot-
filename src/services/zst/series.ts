/**
 * Series details service.
 */

import { cacheWrap } from "../cache/cache.js";
import { zstApi } from "./api.js";
import type { MediaDetails, MediaItem } from "./types.js";

export async function getSeriesDetails(item: MediaItem): Promise<MediaDetails> {
  return cacheWrap(`zst:details:${item.id}`, 600, () => zstApi.details(item));
}
