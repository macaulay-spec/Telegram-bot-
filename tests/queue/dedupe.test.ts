import { describe, expect, it } from "vitest";
import { mediaDedupeKey } from "../../src/services/queue/queues.js";
import type { MediaJobPayload } from "../../src/services/queue/queues.js";

const base: MediaJobPayload = {
  telegramUserId: 123,
  mediaId: "m1",
  mediaType: "movie",
  title: "Titanic",
  detailPath: null,
  season: null,
  episode: null,
  quality: "1080p",
  subtitle: "en",
  variantUrl: "https://cdn.example.test/a.mp4",
  subtitleUrl: null,
};

describe("mediaDedupeKey", () => {
  it("is deterministic for identical jobs", () => {
    expect(mediaDedupeKey(base)).toBe(mediaDedupeKey({ ...base }));
  });

  it("changes when mediaId changes", () => {
    expect(mediaDedupeKey(base)).not.toBe(mediaDedupeKey({ ...base, mediaId: "m2" }));
  });

  it("changes when quality changes", () => {
    expect(mediaDedupeKey(base)).not.toBe(mediaDedupeKey({ ...base, quality: "720p" }));
  });

  it("changes when subtitle changes", () => {
    expect(mediaDedupeKey(base)).not.toBe(mediaDedupeKey({ ...base, subtitle: "none" }));
  });

  it("changes for different episodes", () => {
    const series = { ...base, mediaType: "series" as const, season: 1, episode: 1 };
    expect(mediaDedupeKey(series)).not.toBe(mediaDedupeKey({ ...series, episode: 2 }));
  });

  it("ignores the temporary variant URL (URLs are not part of identity)", () => {
    expect(mediaDedupeKey(base)).toBe(
      mediaDedupeKey({ ...base, variantUrl: "https://cdn.example.test/different.mp4" }),
    );
  });
});
