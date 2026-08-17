/**
 * ZstApi — the typed facade over the ZST HTTP client + mapper.
 * All higher-level services go through this class only.
 */

import { ZstClient } from "./client.js";
import { loadContract, ZstContract } from "./contract.js";
import {
  toMediaDetails,
  toMediaItem,
  toPlaybackInfo,
  toSearchPage,
  toTrendingPage,
} from "./mapper.js";
import { ZstError } from "./types.js";
import type {
  MediaDetails,
  MediaItem,
  MediaType,
  PlaybackInfo,
  SearchPage,
  TrendingPage,
} from "./types.js";

export class ZstApi {
  readonly client: ZstClient;
  readonly contract: ZstContract;

  constructor(contract?: ZstContract) {
    this.contract = contract ?? loadContract();
    this.client = new ZstClient(this.contract);
  }

  get configured(): boolean {
    return this.client.isConfigured;
  }

  private envelope(): string | null {
    return this.contract.responseEnvelope;
  }

  /** Search movies/series (and optionally filter by type). */
  async search(
    query: string,
    opts: { page?: number; perPage?: number; type?: MediaType } = {},
  ): Promise<SearchPage> {
    const page = opts.page ?? 1;
    const def = this.contract.endpoints.search;
    const payload = await this.client.request(def.method, def.path, {
      [this.contract.params.query]: query,
      [this.contract.params.page]: page,
      [this.contract.params.perPage]: opts.perPage ?? 10,
      [this.contract.params.subjectType]:
        opts.type === "series" ? 2 : opts.type === "movie" ? 1 : undefined,
    });
    return toSearchPage(payload, this.envelope(), page);
  }

  /** Trending titles. */
  async trending(page = 1): Promise<TrendingPage> {
    const def = this.contract.endpoints.trending;
    const payload = await this.client.request(def.method, def.path, {
      [this.contract.params.page]: page,
    });
    return toTrendingPage(payload, this.envelope(), page);
  }

  /** Latest/newest titles. */
  async latest(page = 1): Promise<TrendingPage> {
    const def = this.contract.endpoints.latest;
    const payload = await this.client.request(def.method, def.path, {
      [this.contract.params.page]: page,
    });
    return toTrendingPage(payload, this.envelope(), page);
  }

  /** Full details for a movie or series. */
  async details(item: MediaItem): Promise<MediaDetails> {
    const def =
      item.type === "series"
        ? this.contract.endpoints.seriesDetail
        : this.contract.endpoints.movieDetail;
    if (item.detailPath) {
      const payload = await this.client.request(def.method, def.path, {
        subjectId: item.id,
        detailPath: item.detailPath,
      });
      return toMediaDetails(payload, this.envelope(), item);
    }
    // No detailPath: ask the API by id directly on the detail endpoint.
    const payload = await this.client.request(def.method, def.path, {
      subjectId: item.id,
    });
    return toMediaDetails(payload, this.envelope(), item);
  }

  /**
   * Authorized playback info (media variants + subtitle tracks).
   * Must be called fresh — signed/temporary URLs are never cached.
   */
  async playback(item: MediaItem, opts: { season?: number; episode?: number } = {}): Promise<PlaybackInfo> {
    const def = this.contract.endpoints.playback;
    const payload = await this.client.request(def.method, def.path, {
      subjectId: item.id,
      detailPath: item.detailPath,
      season: opts.season,
      episode: opts.episode,
    });
    return toPlaybackInfo(payload, this.envelope());
  }

  /**
   * Resolve a single title by its id — used by deep links.
   * Tries the detail endpoint; the API may return a bare subject.
   */
  async resolveById(id: string, type?: MediaType): Promise<MediaItem> {
    const def = this.contract.endpoints.movieDetail;
    try {
      const payload = await this.client.request(def.method, def.path, {
        subjectId: id,
      });
      const item = toMediaItem(payload);
      if (type) item.type = type;
      return item;
    } catch (err) {
      if (err instanceof ZstError && err.code === "VALIDATION_FAILED") {
        throw new ZstError("Could not resolve that title id", "NOT_FOUND", false);
      }
      throw err;
    }
  }
}

export const zstApi = new ZstApi();
