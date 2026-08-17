/**
 * ZstApi integration test against a mocked HTTP layer (global fetch).
 * Verifies URL construction, auth attachment, envelope unwrapping and
 * honest failure modes — without any real network access.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ZstApi } from "../../src/services/zst/api.js";
import type { ZstContract } from "../../src/services/zst/contract.js";
import { ZstError } from "../../src/services/zst/types.js";
import { searchResponse, searchResponseEnveloped, playbackRaw } from "../fixtures/zst.js";

const contract: ZstContract = {
  baseUrl: "http://zst.test",
  apiKey: "zv_live_test_key",
  apiKeyQueryParam: "api_key",
  apiKeyHeader: null,
  bearerAuth: false,
  endpoints: {
    search: { method: "GET", path: "/search", source: "moviebox-family-reference" },
    trending: { method: "GET", path: "/home/trending", source: "moviebox-family-reference" },
    latest: { method: "GET", path: "/latest", source: "unconfirmed" },
    movieDetail: { method: "GET", path: "/detail/{detailPath}", source: "moviebox-family-reference" },
    seriesDetail: { method: "GET", path: "/detail/{detailPath}", source: "moviebox-family-reference" },
    seasons: null,
    episodes: null,
    playback: { method: "GET", path: "/api/stream/{subjectId}", source: "moviebox-family-reference" },
    subtitles: null,
  },
  params: {
    query: "q",
    page: "page",
    perPage: "perPage",
    subjectType: "type",
    subjectId: "id",
    detailPath: "detail_path",
    season: "season",
    episode: "episode",
  },
  responseEnvelope: null,
};

describe("ZstApi with mocked fetch", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("searches with query params, pagination and the API key", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(searchResponse), { status: 200 }),
    );
    const api = new ZstApi(contract);
    const page = await api.search("titanic", { page: 1, perPage: 10 });

    expect(page.items).toHaveLength(2);
    const url = new URL(String(fetchMock.mock.calls[0]![0]));
    expect(url.pathname).toBe("/search");
    expect(url.searchParams.get("q")).toBe("titanic");
    expect(url.searchParams.get("page")).toBe("1");
    expect(url.searchParams.get("api_key")).toBe("zv_live_test_key");
  });

  it("unwraps the configured response envelope", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(searchResponseEnveloped), { status: 200 }),
    );
    const api = new ZstApi({ ...contract, responseEnvelope: "data" });
    const page = await api.search("titanic");
    expect(page.items).toHaveLength(2);
  });

  it("builds detail URLs with placeholders", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(playbackRaw), { status: 200 }));
    const api = new ZstApi(contract);
    await api.playback({
      id: "m1",
      type: "movie",
      title: "Titanic",
      year: null,
      rating: null,
      genres: [],
      overview: null,
      posterUrl: null,
      language: null,
      detailPath: "titanic-path",
    });
    const url = new URL(String(fetchMock.mock.calls[0]![0]));
    expect(url.pathname).toBe("/api/stream/m1");
    expect(url.searchParams.get("detail_path")).toBe("titanic-path");
  });

  it("surfaces 401 as UNAUTHORIZED without retries", async () => {
    fetchMock.mockResolvedValue(new Response("denied", { status: 401 }));
    const api = new ZstApi(contract);
    await expect(api.search("titanic")).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("surfaces 404 as NOT_FOUND", async () => {
    fetchMock.mockResolvedValue(new Response("missing", { status: 404 }));
    const api = new ZstApi(contract);
    await expect(api.search("titanic")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("retries 503s with backoff, then raises UNAVAILABLE", async () => {
    fetchMock.mockResolvedValue(new Response("boom", { status: 503 }));
    const api = new ZstApi(contract);
    await expect(api.search("titanic")).rejects.toBeInstanceOf(ZstError);
    expect(fetchMock.mock.calls.length).toBe(4); // 1 + 3 retries
  });

  it("rejects non-JSON responses as VALIDATION_FAILED", async () => {
    fetchMock.mockResolvedValue(new Response("<html>not json</html>", { status: 200 }));
    const api = new ZstApi(contract);
    await expect(api.search("titanic")).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});
