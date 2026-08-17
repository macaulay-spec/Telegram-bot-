/**
 * Domain types for the ZST adapter.
 *
 * These are the ONLY types the rest of the application sees. Raw ZST
 * responses are validated with Zod and mapped into these types in
 * mapper.ts — the application never touches raw API JSON directly.
 */

export type MediaType = "movie" | "series";

export interface MediaItem {
  /** stable ZST id for this title */
  id: string;
  type: MediaType;
  title: string;
  /** release year, when provided by the API */
  year: number | null;
  /** rating (e.g. IMDb), when provided */
  rating: number | null;
  genres: string[];
  overview: string | null;
  posterUrl: string | null;
  /** language / country label when provided */
  language: string | null;
  /** path used for detail lookups, when the API uses one */
  detailPath: string | null;
}

export interface MediaDetails extends MediaItem {
  /** runtime in minutes, when provided */
  runtimeMinutes: number | null;
  /** series only: seasons summary when provided */
  seasons: SeasonSummary[] | null;
  /** series only: full episode map when provided by the detail endpoint */
  episodesBySeason: Record<number, EpisodeSummary[]> | null;
  /** series only: episode count fallback */
  episodeCount: number | null;
}

export interface SeasonSummary {
  number: number;
  episodeCount: number | null;
}

export interface EpisodeSummary {
  season: number;
  episode: number;
  title: string | null;
  overview: string | null;
  /** provider id for the specific episode (if the API exposes one) */
  id: string | null;
}

export interface MediaVariant {
  /** provider id for this media file, if any */
  id: string | null;
  /** human label, e.g. "1080p" */
  quality: string;
  /** vertical resolution in pixels, when known (e.g. 1080) */
  resolution: number | null;
  /** authorized media URL — temporary/signed, NEVER cached permanently */
  url: string;
  /** size in bytes, when known */
  sizeBytes: number | null;
  /** container hint from the URL (e.g. "mp4") */
  container: string | null;
}

export interface SubtitleTrack {
  id: string | null;
  /** ISO-639-1 code, e.g. "en" */
  lang: string;
  /** human label, e.g. "English" */
  langName: string;
  /** authorized subtitle file URL */
  url: string;
  /** sync delay in ms, when provided */
  delayMs: number | null;
}

export interface PlaybackInfo {
  variants: MediaVariant[];
  subtitles: SubtitleTrack[];
  /** does the API say this title has a playable resource? */
  hasResource: boolean;
  /** API-imposed restriction flag */
  limited: boolean;
  limitedCode: string | null;
}

export interface SearchPage {
  items: MediaItem[];
  page: number;
  totalPages: number | null;
  totalCount: number | null;
  hasMore: boolean;
  nextPage: number | null;
}

export interface TrendingPage {
  items: MediaItem[];
  page: number;
  hasMore: boolean;
  nextPage: number | null;
}

export type LatestPage = TrendingPage;

export interface EpisodeDetails extends MediaDetails {
  selectedSeason: number;
  selectedEpisode: number;
  episodeTitle: string | null;
  episodeOverview: string | null;
}

export class ZstError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "NOT_CONFIGURED"
      | "NOT_FOUND"
      | "UNAUTHORIZED"
      | "RATE_LIMITED"
      | "UNAVAILABLE"
      | "VALIDATION_FAILED"
      | "CAPABILITY_UNAVAILABLE",
    public readonly retryable: boolean,
  ) {
    super(message);
    this.name = "ZstError";
  }
}
