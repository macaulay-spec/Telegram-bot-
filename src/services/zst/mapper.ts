/**
 * Maps validated ZST responses into the application's domain types.
 *
 * Rule: map ONLY fields the API actually provided. Anything absent stays
 * null/empty — the UI layer renders only what exists. No fabrication.
 */

import { z } from "zod";
import type {
  EpisodeSummary,
  MediaDetails,
  MediaItem,
  MediaType,
  MediaVariant,
  PlaybackInfo,
  SearchPage,
  SeasonSummary,
  SubtitleTrack,
  TrendingPage,
} from "./types.js";
import { ZstError } from "./types.js";
import {
  detailResponseSchema,
  mediaItemRawSchema,
  playbackResponseSchema,
  searchResponseSchema,
  trendingResponseSchema,
} from "./schemas.js";

type MediaItemRaw = z.infer<typeof mediaItemRawSchema>;

const MOVIE_SUBJECT_TYPES = new Set([1, "1", "movie", "movies", "MOVIE"]);
const SERIES_SUBJECT_TYPES = new Set([2, "2", "tv", "series", "tv-series", "tv_series", "TV_SERIES", "TV", "drama", "anime"]);

export function toMediaType(raw: MediaItemRaw): MediaType {
  const value = raw.subjectType ?? raw.type;
  if (value === undefined || value === null) return "movie";
  if (SERIES_SUBJECT_TYPES.has(value)) return "series";
  return "movie";
}

function pickTitle(raw: MediaItemRaw): string | null {
  return (raw.title ?? raw.name ?? null)?.toString().trim() || null;
}

function pickYear(raw: MediaItemRaw): number | null {
  const candidate = raw.year ?? raw.releaseDate;
  if (candidate === null || candidate === undefined) return null;
  if (typeof candidate === "number") {
    return Number.isFinite(candidate) && candidate > 0 ? Math.floor(candidate) : null;
  }
  const match = String(candidate).match(/\b(19|20)\d{2}\b/);
  return match ? Number(match[0]) : null;
}

function pickGenres(raw: MediaItemRaw): string[] {
  const value = raw.genre ?? raw.genres;
  if (!value) return [];
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  return String(value)
    .split(",")
    .map((g) => g.trim())
    .filter(Boolean);
}

function pickOverview(raw: MediaItemRaw): string | null {
  return (raw.description ?? raw.overview ?? null)?.toString().trim() || null;
}

function pickPoster(raw: MediaItemRaw): string | null {
  const cover = raw.cover ?? raw.image;
  const fromCover =
    cover && typeof cover === "object" ? (cover.url ?? cover.thumbnail ?? null) : null;
  return (raw.posterUrl ?? raw.poster ?? fromCover ?? null)?.toString().trim() || null;
}

export function toMediaItem(raw: unknown): MediaItem {
  const parsed = mediaItemRawSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ZstError(
      `ZST item shape did not match the contract: ${firstIssue(parsed.error)}`,
      "VALIDATION_FAILED",
      false,
    );
  }
  const item = parsed.data;
  const id = item.subjectId ?? item.id;
  if (id === undefined || id === null || String(id).trim() === "") {
    throw new ZstError("ZST item is missing its id", "VALIDATION_FAILED", false);
  }
  const title = pickTitle(item);
  if (!title) {
    throw new ZstError("ZST item is missing its title", "VALIDATION_FAILED", false);
  }
  return {
    id: String(id),
    type: toMediaType(item),
    title,
    year: pickYear(item),
    rating: item.imdbRatingValue ?? item.imdbRating ?? item.rating ?? null,
    genres: pickGenres(item),
    overview: pickOverview(item),
    posterUrl: pickPoster(item),
    language: (item.countryName ?? item.language ?? null)?.toString() || null,
    detailPath: (item.detailPath ?? item.slug ?? null)?.toString() || null,
  };
}

function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  return issue ? `${issue.path.join(".")}: ${issue.message}` : "unknown";
}

function unwrapEnvelope(payload: unknown, envelope: string | null): unknown {
  if (!envelope) return payload;
  if (payload && typeof payload === "object" && envelope in payload) {
    return (payload as Record<string, unknown>)[envelope];
  }
  return payload;
}

export function toSearchPage(rawPayload: unknown, envelope: string | null, requestedPage = 1): SearchPage {
  const payload = unwrapEnvelope(rawPayload, envelope);
  const parsed = searchResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new ZstError(
      `ZST search response did not match the contract: ${firstIssue(parsed.error)}`,
      "VALIDATION_FAILED",
      false,
    );
  }
  const data = parsed.data;
  const rawItems = data.items ?? data.subjectList ?? data.results ?? [];
  const items = rawItems.map(toMediaItem);

  const pager = data.pager ?? null;
  const page = pager?.page ?? data.page ?? requestedPage;
  const totalCount = pager?.totalCount ?? null;
  const totalPages = pager?.totalPages ?? (pager?.perPage && totalCount !== null ? Math.max(1, Math.ceil(totalCount / pager.perPage)) : null);
  const hasMore = pager?.hasMore ?? data.hasMore ?? (pager?.nextPage != null && pager.nextPage > page);
  const nextPage = pager?.nextPage ?? data.nextPage ?? (hasMore ? page + 1 : null);

  return { items, page, totalPages, totalCount, hasMore, nextPage };
}

export function toTrendingPage(rawPayload: unknown, envelope: string | null, requestedPage = 1): TrendingPage {
  const payload = unwrapEnvelope(rawPayload, envelope);
  const parsed = trendingResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new ZstError(
      `ZST trending response did not match the contract: ${firstIssue(parsed.error)}`,
      "VALIDATION_FAILED",
      false,
    );
  }
  const data = parsed.data;
  const rawItems = data.subjectList ?? data.items ?? data.list ?? data.results ?? [];
  const items = rawItems.map(toMediaItem);
  const hasMore = data.hasMore ?? false;
  const nextPage = data.nextPage ?? (hasMore ? requestedPage + 1 : null);
  return { items, page: requestedPage, hasMore, nextPage };
}

// ---- Detail mapping -------------------------------------------------------

interface DetailShape {
  item?: unknown;
  detail?: unknown;
  subject?: unknown;
  seasons?: unknown;
  episodes?: unknown;
}

function coerceDetailShape(payload: unknown): Record<string, unknown> {
  const parsed = detailResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new ZstError("ZST detail response is not an object", "VALIDATION_FAILED", false);
  }
  const data = parsed.data as Record<string, unknown>;
  // Some providers wrap the detail in `data` / `detail` / `item` / `subject`.
  const inner = (data["data"] ?? data["detail"] ?? data["item"] ?? data["subject"]) as
    | Record<string, unknown>
    | undefined;
  return (inner && typeof inner === "object" ? inner : data) as Record<string, unknown>;
}

function extractEpisodeNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const match = String(value ?? "").match(/(\d+)/);
  return match ? Number(match[1]) : null;
}

function extractSeasonNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const match = String(value ?? "").match(/(\d+)/);
  return match ? Number(match[1]) : null;
}

/** Parse season/episode structures from a series detail payload. */
export function parseSeasonsAndEpisodes(shape: Record<string, unknown>): {
  seasons: SeasonSummary[] | null;
  episodesBySeason: Record<number, EpisodeSummary[]> | null;
} {
  let seasons: SeasonSummary[] | null = null;
  const episodesBySeason: Record<number, EpisodeSummary[]> = {};

  const rawSeasons = shape["seasons"] ?? shape["seasonList"] ?? shape["season_list"];
  if (Array.isArray(rawSeasons)) {
    seasons = [];
    for (const raw of rawSeasons) {
      if (!raw || typeof raw !== "object") continue;
      const obj = raw as Record<string, unknown>;
      const number = extractSeasonNumber(obj["number"] ?? obj["season"] ?? obj["seasonNumber"] ?? obj["season_number"]);
      if (number === null) continue;
      let count: number | null = null;
      const rawCount = obj["episodeCount"] ?? obj["episodes"] ?? obj["episode_count"] ?? obj["count"];
      if (typeof rawCount === "number") count = rawCount;
      else if (Array.isArray(rawCount)) count = rawCount.length;
      else if (rawCount != null) {
        const n = extractEpisodeNumber(rawCount);
        if (n !== null) count = n;
      }
      seasons.push({ number, episodeCount: count });

      const rawEpisodes = Array.isArray(obj["episodes"]) ? obj["episodes"] : Array.isArray(obj["episodeList"]) ? obj["episodeList"] : null;
      if (rawEpisodes) {
        episodesBySeason[number] = rawEpisodes.map((rawEp) => toEpisodeSummary(rawEp, number)).filter((e): e is EpisodeSummary => e !== null);
      }
    }
  }

  // Flat episode list (possibly all seasons in one array).
  const flat = shape["episodes"] ?? shape["episodeList"] ?? shape["episode_list"];
  if (Array.isArray(flat)) {
    for (const raw of flat) {
      if (!raw || typeof raw !== "object") continue;
      const obj = raw as Record<string, unknown>;
      const season = extractSeasonNumber(obj["season"] ?? obj["seasonNumber"] ?? obj["season_number"]) ?? 1;
      const episode = toEpisodeSummary(obj, season);
      if (!episode) continue;
      (episodesBySeason[season] ??= []).push(episode);
      const existing = seasons?.find((s) => s.number === season);
      if (!existing) {
        (seasons ??= []).push({ number: season, episodeCount: 1 });
      } else if (existing.episodeCount === null) {
        existing.episodeCount = 1;
      }
    }
    // Fix counts after the fact.
    for (const s of seasons ?? []) {
      const eps = episodesBySeason[s.number];
      if (eps && eps.length > 0) s.episodeCount = eps.length;
    }
  }

  return {
    seasons,
    episodesBySeason: Object.keys(episodesBySeason).length > 0 ? episodesBySeason : null,
  };
}

function toEpisodeSummary(raw: unknown, defaultSeason: number): EpisodeSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const episode = extractEpisodeNumber(
    obj["episode"] ?? obj["episodeNumber"] ?? obj["episode_number"] ?? obj["number"] ?? obj["e"],
  );
  if (episode === null) return null;
  return {
    season: extractSeasonNumber(obj["season"] ?? obj["seasonNumber"] ?? obj["season_number"] ?? obj["s"]) ?? defaultSeason,
    episode,
    title: (obj["title"] ?? obj["name"] ?? null)?.toString() || null,
    overview: (obj["description"] ?? obj["overview"] ?? obj["plot"] ?? null)?.toString() || null,
    id: (obj["id"] ?? obj["episodeId"] ?? null)?.toString() || null,
  };
}

/** Map a raw episode-list payload (dedicated episodes endpoint) into episodes. */
export function toEpisodeList(rawPayload: unknown, defaultSeason: number): EpisodeSummary[] {
  const rawList: unknown[] = Array.isArray(rawPayload)
    ? rawPayload
    : rawPayload && typeof rawPayload === "object" && Array.isArray((rawPayload as Record<string, unknown>)["items"])
      ? ((rawPayload as Record<string, unknown>)["items"] as unknown[])
      : [];
  return rawList
    .map((raw) => toEpisodeSummary(raw, defaultSeason))
    .filter((e): e is EpisodeSummary => e !== null)
    .sort((a, b) => a.episode - b.episode);
}

export function toMediaDetails(rawPayload: unknown, envelope: string | null, item: MediaItem): MediaDetails {
  const shape = coerceDetailShape(unwrapEnvelope(rawPayload, envelope));
  const merged: Record<string, unknown> = { ...item, ...shape };

  let rating: number | null = item.rating;
  if (typeof merged["imdbRatingValue"] === "number") rating = merged["imdbRatingValue"] as number;
  else if (typeof merged["rating"] === "number") rating = merged["rating"] as number;
  else if (typeof merged["imdbRating"] === "number") rating = merged["imdbRating"] as number;

  const durationRaw = merged["duration"] ?? merged["runtime"] ?? merged["runtimeMinutes"];
  let runtimeMinutes: number | null = null;
  if (typeof durationRaw === "number" && Number.isFinite(durationRaw)) {
    // Family APIs report duration in seconds; if it looks like minutes, keep it.
    runtimeMinutes = durationRaw >= 1000 ? Math.round(durationRaw / 60) : Math.round(durationRaw);
  }

  const { seasons, episodesBySeason } = parseSeasonsAndEpisodes(merged);
  const episodeCountRaw = merged["episodeCount"] ?? merged["episode_count"] ?? merged["totalEpisodes"];
  let episodeCount: number | null = null;
  if (typeof episodeCountRaw === "number") episodeCount = episodeCountRaw;
  else if (episodeCountRaw != null) episodeCount = extractEpisodeNumber(episodeCountRaw);

  return {
    id: item.id,
    type: item.type,
    title: (merged["title"] ?? item.title)?.toString() || item.title,
    year: typeof merged["year"] === "number" ? merged["year"] : item.year,
    rating,
    genres: Array.isArray(merged["genres"]) && merged["genres"].length > 0 ? merged["genres"].map(String) : item.genres,
    overview: (merged["overview"] ?? merged["description"] ?? item.overview)?.toString() || null,
    posterUrl: (merged["posterUrl"] ?? item.posterUrl)?.toString() || null,
    language: (merged["language"] ?? merged["countryName"] ?? item.language)?.toString() || null,
    detailPath: item.detailPath,
    runtimeMinutes,
    seasons,
    episodesBySeason,
    episodeCount,
  };
}

// ---- Playback mapping -----------------------------------------------------

function qualityFromResolution(resolution: number | null): string {
  if (resolution === null) return "unknown";
  if (resolution >= 2000) return "4K";
  if (resolution >= 1080) return "1080p";
  if (resolution >= 720) return "720p";
  if (resolution >= 480) return "480p";
  if (resolution >= 360) return "360p";
  return `${resolution}p`;
}

function containerFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.toLowerCase();
    const match = path.match(/\.(mp4|mkv|webm|m3u8|ts|mov|avi)(\?|$)/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

export function toPlaybackInfo(rawPayload: unknown, envelope: string | null): PlaybackInfo {
  const payload = unwrapEnvelope(rawPayload, envelope);
  const parsed = playbackResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new ZstError(
      `ZST playback response did not match the contract: ${firstIssue(parsed.error)}`,
      "VALIDATION_FAILED",
      false,
    );
  }
  const data = parsed.data;
  // `downloads` may be a nested object ({downloads, captions, …}) or a
  // flat array of media files, depending on the provider.
  const nested = Array.isArray(data.downloads) ? null : data.downloads ?? null;
  const flatFiles = Array.isArray(data.downloads) ? data.downloads : null;
  const rawFiles = flatFiles ?? nested?.downloads ?? nested?.files ?? data.files ?? [];
  const rawCaptions = nested
    ? nested.captions ?? nested.subtitles
    : data.captions ?? data.subtitles;
  const rawCaptionsList = rawCaptions ?? [];
  const limited = data.limited ?? nested?.limited ?? false;
  const limitedCode = data.limitedCode ?? nested?.limitedCode ?? null;
  const hasResource = data.hasResource ?? nested?.hasResource ?? rawFiles.length > 0;

  const variants: MediaVariant[] = [];
  for (const raw of rawFiles) {
    const url = raw.url ?? raw.playUrl ?? raw.src;
    if (!url || typeof url !== "string") continue; // never invent URLs
    const resolution =
      typeof raw.resolution === "number"
        ? raw.resolution
        : raw.quality && /^\d+$/.test(String(raw.quality))
          ? Number(raw.quality)
          : null;
    const qualityLabel =
      (raw.quality?.toString() ?? null) || qualityFromResolution(resolution);
    variants.push({
      id: raw.id?.toString() ?? null,
      quality: qualityLabel,
      resolution,
      url,
      sizeBytes: (raw.size ?? raw.fileSize ?? null) as number | null,
      container: containerFromUrl(url),
    });
  }

  const subtitles: SubtitleTrack[] = [];
  for (const raw of rawCaptionsList) {
    const url = raw.url;
    if (!url || typeof url !== "string") continue;
    const lang = (raw.lan ?? raw.lang ?? raw.language ?? null)?.toString() || null;
    const langName = (raw.lanName ?? raw.langName ?? null)?.toString() || lang || "Unknown";
    subtitles.push({
      id: raw.id?.toString() ?? null,
      lang: (lang ?? "unknown").toLowerCase(),
      langName: langName ?? "Unknown",
      url,
      delayMs: raw.delay ?? null,
    });
  }

  const singleUrl = typeof data.url === "string" && data.url ? data.url : null;
  if (variants.length === 0 && singleUrl) {
    variants.push({
      id: null,
      quality: "default",
      resolution: null,
      url: singleUrl,
      sizeBytes: null,
      container: containerFromUrl(singleUrl),
    });
  }

  return {
    variants,
    subtitles,
    hasResource,
    limited,
    limitedCode,
  };
}

/** Prefer English subtitles (en / eng / english), as required by the spec. */
export function preferEnglishSubtitles(subtitles: SubtitleTrack[]): SubtitleTrack | null {
  if (subtitles.length === 0) return null;
  const english =
    subtitles.find((s) => s.lang.toLowerCase() === "en" || s.lang.toLowerCase() === "eng") ??
    subtitles.find((s) => s.langName.toLowerCase().includes("english"));
  return english ?? null;
}
