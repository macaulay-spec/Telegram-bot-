import { describe, expect, it } from "vitest";
import { escapeHtml, formatSize, MSG } from "../../src/bot/messages.js";
import {
  episodeDetailsText,
  movieDetailsText,
  seriesDetailsText,
} from "../../src/bot/formatters.js";
import type { MediaDetails } from "../../src/services/zst/types.js";

const movie: MediaDetails = {
  id: "m1",
  type: "movie",
  title: "Titanic",
  year: 1997,
  rating: 7.9,
  genres: ["Drama", "Romance"],
  overview: "A love story.",
  posterUrl: null,
  language: "United States",
  detailPath: "titanic",
  runtimeMinutes: 195,
  seasons: null,
  episodesBySeason: null,
  episodeCount: null,
};

const series: MediaDetails = {
  ...movie,
  type: "series",
  title: "Merlin",
  year: 2008,
  rating: 7.9,
  genres: ["Drama"],
  overview: "Young warlock.",
  language: "United Kingdom",
  runtimeMinutes: null,
  seasons: [
    { number: 1, episodeCount: 13 },
    { number: 2, episodeCount: 13 },
  ],
};

describe("detail formatters", () => {
  it("renders only fields that exist", () => {
    const text = movieDetailsText(movie);
    expect(text).toContain("Titanic");
    expect(text).toContain("📅");
    expect(text).toContain("1997");
    expect(text).toContain("⭐ Rating: 7.9");
    expect(text).toContain("⏱ Runtime: 195 min");
    expect(text).toContain("A love story.");
  });

  it("omits absent fields entirely", () => {
    const bare: MediaDetails = {
      ...movie,
      year: null,
      rating: null,
      genres: [],
      overview: null,
      language: null,
      runtimeMinutes: null,
    };
    const text = movieDetailsText(bare);
    expect(text).not.toContain("📅");
    expect(text).not.toContain("⭐");
    expect(text).not.toContain("🎭");
    expect(text).not.toContain("🌍");
    expect(text).not.toContain("⏱");
  });

  it("renders series with season count", () => {
    const text = seriesDetailsText(series);
    expect(text).toContain("📺 Seasons: 2");
  });

  it("renders episode codes SxxExx", () => {
    const text = episodeDetailsText(series, 1, {
      season: 1,
      episode: 3,
      title: "The Mark of Nimueh",
      overview: "A plague.",
      id: null,
    });
    expect(text).toContain("S01E03");
    expect(text).toContain("The Mark of Nimueh");
  });
});

describe("helpers", () => {
  it("escapes HTML in user-controlled strings", () => {
    // Telegram HTML parse mode requires escaping < > & (quotes are fine).
    expect(escapeHtml('<b onclick="x">Titanic & Jack</b>')).toBe(
      '&lt;b onclick="x"&gt;Titanic &amp; Jack&lt;/b&gt;',
    );
  });

  it("formats sizes", () => {
    expect(formatSize(2 * 1024 ** 3)).toContain("2.00 GB");
    expect(formatSize(1.5 * 1024 ** 2)).toContain("1.5 MB");
    expect(formatSize(2048)).toBe("2 KB");
  });

  it("provides the required user-facing message set", () => {
    expect(MSG.unavailable).toContain("temporarily unavailable");
    expect(MSG.noResults).toBe("🔎 No results found.");
    expect(MSG.invalidSelection).toContain("no longer available");
    expect(MSG.processingFailure).toContain("couldn't prepare that media");
    expect(MSG.queued("Titanic", "1080p", "English")).toContain("DOWNLOAD QUEUED");
  });
});
