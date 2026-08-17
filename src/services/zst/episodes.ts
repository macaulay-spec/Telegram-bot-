/**
 * Episodes service — episodes are always retrieved dynamically.
 */

import { getSeriesDetails } from "./series.js";
import { zstApi } from "./api.js";
import { toEpisodeList } from "./mapper.js";
import { ZstError } from "./types.js";
import type { EpisodeSummary, MediaItem } from "./types.js";

export async function getEpisodes(
  item: MediaItem,
  season: number,
): Promise<EpisodeSummary[]> {
  const details = await getSeriesDetails(item);
  const episodes = details.episodesBySeason?.[season];
  if (episodes && episodes.length > 0) {
    return [...episodes].sort((a, b) => a.episode - b.episode);
  }

  // Fallback: a dedicated episodes endpoint, if the contract defines one.
  const def = zstApi.contract.endpoints.episodes;
  if (def) {
    const payload = await zstApi.client.request(def.method, def.path, {
      subjectId: item.id,
      season,
    });
    const mapped = toEpisodeList(payload, season);
    if (mapped.length > 0) return mapped;
  }

  throw new ZstError(
    `The ZST API did not provide episodes for season ${season}`,
    "CAPABILITY_UNAVAILABLE",
    false,
  );
}
