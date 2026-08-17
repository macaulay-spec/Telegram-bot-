/**
 * Seasons service — always derived dynamically from series details.
 * The application never assumes a fixed season count.
 */

import { getSeriesDetails } from "./series.js";
import { ZstError } from "./types.js";
import type { MediaItem, SeasonSummary } from "./types.js";

export async function getSeasons(item: MediaItem): Promise<SeasonSummary[]> {
  const details = await getSeriesDetails(item);
  const seasons = details.seasons;
  if (!seasons || seasons.length === 0) {
    // If the API provides no explicit season list but we know episodes,
    // derive seasons from them — still never inventing numbers.
    if (details.episodesBySeason) {
      return Object.keys(details.episodesBySeason)
        .map(Number)
        .filter((n) => Number.isFinite(n))
        .sort((a, b) => a - b)
        .map((number) => ({
          number,
          episodeCount: details.episodesBySeason![number]!.length,
        }));
    }
    if (details.episodeCount !== null && details.episodeCount > 0) {
      return [{ number: 1, episodeCount: details.episodeCount }];
    }
    throw new ZstError(
      "The ZST API did not provide season information for this series",
      "CAPABILITY_UNAVAILABLE",
      false,
    );
  }
  return [...seasons].sort((a, b) => a.number - b.number);
}
