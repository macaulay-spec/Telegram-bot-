import { describe, expect, it } from "vitest";
import {
  preferEnglishSubtitles,
  toMediaDetails,
  toMediaItem,
  toPlaybackInfo,
  toSearchPage,
  toTrendingPage,
  parseSeasonsAndEpisodes,
} from "../../src/services/zst/mapper.js";
import { ZstError } from "../../src/services/zst/types.js";
import {
  brokenItemRaw,
  movieDetailRaw,
  movieItemRaw,
  playbackRaw,
  playbackRawEnveloped,
  searchResponse,
  searchResponseEnveloped,
  seriesDetailRaw,
  seriesItemRaw,
  trendingResponse,
} from "../fixtures/zst.js";

describe("toMediaItem", () => {
  it("maps a movie item with all family fields", () => {
    const item = toMediaItem(movieItemRaw);
    expect(item.id).toBe("206379412718240440");
    expect(item.type).toBe("movie");
    expect(item.title).toBe("Titanic");
    expect(item.year).toBe(1997);
    expect(item.rating).toBe(7.9);
    expect(item.genres).toEqual(["Drama", "Romance"]);
    expect(item.posterUrl).toBe("https://cdn.example.test/posters/titanic.jpg");
    expect(item.detailPath).toBe("titanic-kGoZgiDdff");
  });

  it("classifies series items", () => {
    const item = toMediaItem(seriesItemRaw);
    expect(item.type).toBe("series");
  });

  it("never fabricates a title or id", () => {
    expect(() => toMediaItem(brokenItemRaw)).toThrowError(ZstError);
  });
});

describe("toSearchPage", () => {
  it("maps pager + items", () => {
    const page = toSearchPage(searchResponse, null, 1);
    expect(page.items).toHaveLength(2);
    expect(page.totalCount).toBe(2);
    expect(page.hasMore).toBe(false);
    expect(page.items[0]!.title).toBe("Titanic");
  });

  it("unwraps an envelope when configured", () => {
    const page = toSearchPage(searchResponseEnveloped, "data", 1);
    expect(page.items).toHaveLength(2);
  });

  it("returns an empty page when the API returns no items", () => {
    const page = toSearchPage({ pager: { page: 1 }, items: [] }, null, 1);
    expect(page.items).toEqual([]);
    expect(page.hasMore).toBe(false);
  });
});

describe("toTrendingPage", () => {
  it("maps subjectList", () => {
    const page = toTrendingPage(trendingResponse, null, 1);
    expect(page.items).toHaveLength(2);
    expect(page.items[1]!.type).toBe("series");
  });
});

describe("parseSeasonsAndEpisodes", () => {
  it("parses nested seasons with episodes", () => {
    const { seasons, episodesBySeason } = parseSeasonsAndEpisodes(seriesDetailRaw);
    expect(seasons).toHaveLength(2);
    expect(seasons![0]).toEqual({ number: 1, episodeCount: 3 });
    expect(episodesBySeason![2]).toHaveLength(2);
    expect(episodesBySeason![1]![0]!.title).toBe("The Dragon's Call");
  });

  it("parses a flat episode list into seasons", () => {
    const { seasons, episodesBySeason } = parseSeasonsAndEpisodes({
      episodes: [
        { season: 1, episode: 1, title: "Pilot" },
        { season: 1, episode: 2, title: "Second" },
        { season: 2, episode: 1, title: "Two-One" },
      ],
    });
    expect(seasons!.map((s) => s.number)).toEqual([1, 2]);
    expect(episodesBySeason![1]).toHaveLength(2);
    expect(episodesBySeason![2]![0]!.title).toBe("Two-One");
  });

  it("returns nulls when the API provides nothing", () => {
    const { seasons, episodesBySeason } = parseSeasonsAndEpisodes({});
    expect(seasons).toBeNull();
    expect(episodesBySeason).toBeNull();
  });
});

describe("toMediaDetails", () => {
  it("keeps only supplied fields and converts duration seconds → minutes", () => {
    const item = toMediaItem(movieItemRaw);
    const details = toMediaDetails(movieDetailRaw, null, item);
    expect(details.runtimeMinutes).toBe(195);
    expect(details.title).toBe("Titanic");
    expect(details.seasons).toBeNull();
  });
});

describe("toPlaybackInfo", () => {
  it("maps variants, captions and flags", () => {
    const info = toPlaybackInfo(playbackRaw, null);
    expect(info.variants.map((v) => v.quality)).toEqual(["1080p", "720p", "480p"]);
    expect(info.variants[0]!.container).toBe("mp4");
    expect(info.subtitles.map((s) => s.lang)).toEqual(["en", "fr"]);
    expect(info.hasResource).toBe(true);
    expect(info.limited).toBe(false);
  });

  it("unwraps envelopes", () => {
    const info = toPlaybackInfo(playbackRawEnveloped, "data");
    expect(info.variants).toHaveLength(3);
  });

  it("ignores files without URLs (never invents links)", () => {
    const info = toPlaybackInfo(
      { downloads: [{ id: "x", resolution: 1080 }, { id: "y", url: "https://cdn.example.test/f.mp4", resolution: 720 }] },
      null,
    );
    expect(info.variants).toHaveLength(1);
    expect(info.variants[0]!.quality).toBe("720p");
  });
});

describe("preferEnglishSubtitles", () => {
  const tracks = toPlaybackInfo(playbackRaw, null).subtitles;
  it("prefers the english track when available", () => {
    expect(preferEnglishSubtitles(tracks)!.lang).toBe("en");
  });
  it("returns null when nothing is available", () => {
    expect(preferEnglishSubtitles([])).toBeNull();
  });
  it("prefers english even when listed later", () => {
    const info = toPlaybackInfo(
      {
        captions: [
          { lan: "fr", lanName: "French", url: "https://cdn.example.test/fr.srt" },
          { lan: "en", lanName: "English", url: "https://cdn.example.test/en.srt" },
        ],
      },
      null,
    );
    expect(preferEnglishSubtitles(info.subtitles)!.lang).toBe("en");
  });
});
