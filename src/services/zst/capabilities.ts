/**
 * ZST capability probing.
 *
 * Used by `npm run contract:check` and the admin panel to verify, against
 * the LIVE ZST API, which capabilities/endpoints actually work — and to
 * print exactly what is misconfigured. This is the honest alternative to
 * assuming an API contract that has not been documented yet.
 */

import { ZstApi } from "./api.js";
import { loadContract, ZstContract } from "./contract.js";
import { ZstError } from "./types.js";

export interface CapabilityResult {
  capability: string;
  status: "ok" | "failed" | "skipped" | "not-configured";
  endpoint?: string;
  detail?: string;
  sample?: unknown;
}

export async function probeCapabilities(api: ZstApi = new ZstApi()): Promise<CapabilityResult[]> {
  const results: CapabilityResult[] = [];
  const contract: ZstContract = api.contract;

  /** Run a probe; probe bodies push their own "ok" entries and throw on failure. */
  const attempt = async (
    capability: string,
    run: () => Promise<void>,
    endpoint?: string,
  ): Promise<void> => {
    try {
      await run();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      results.push({ capability, status: "failed", endpoint, detail: message });
    }
  };

  if (!api.configured) {
    return [
      {
        capability: "zst-api",
        status: "not-configured",
        detail: "ZST_API_BASE_URL is not set — set it and re-run this check.",
      },
    ];
  }

  // Search — probe with a generic query.
  await attempt(
    "search",
    async () => {
      const page = await api.search("spider", { page: 1, perPage: 3 });
      results.push({
        capability: "search",
        status: "ok",
        endpoint: contract.endpoints.search.path,
        sample: { firstItem: page.items[0]?.title ?? null, count: page.items.length },
      });
    },
    contract.endpoints.search.path,
  );

  // Trending / latest
  await attempt("trending", async () => {
    const page = await api.trending(1);
    results.push({
      capability: "trending",
      status: "ok",
      endpoint: contract.endpoints.trending.path,
      sample: { count: page.items.length },
    });
  }, contract.endpoints.trending.path);

  await attempt("latest", async () => {
    const page = await api.latest(1);
    results.push({
      capability: "latest",
      status: "ok",
      endpoint: contract.endpoints.latest.path,
      sample: { count: page.items.length },
    });
  }, contract.endpoints.latest.path);

  if (contract.endpoints.seasons === null) {
    results.push({ capability: "seasons", status: "skipped", detail: "Expected embedded in series detail responses." });
  }
  if (contract.endpoints.episodes === null) {
    results.push({ capability: "episodes", status: "skipped", detail: "Expected embedded in series detail responses." });
  }
  if (contract.endpoints.subtitles === null) {
    results.push({ capability: "subtitles", status: "skipped", detail: "Expected embedded in playback responses." });
  }

  // Details + playback: only possible with a real id. If search worked, use its first item.
  try {
    const searchPage = await api.search("spider", { page: 1, perPage: 3 });
    const sampleItem = searchPage.items[0];
    if (sampleItem) {
      await attempt(
        "details",
        async () => {
          const details = await api.details(sampleItem);
          results.push({
            capability: "details",
            status: "ok",
            endpoint:
              sampleItem.type === "series"
                ? contract.endpoints.seriesDetail.path
                : contract.endpoints.movieDetail.path,
            sample: { title: details.title, seasons: details.seasons?.length ?? null },
          });
        },
        sampleItem.type === "series"
          ? contract.endpoints.seriesDetail.path
          : contract.endpoints.movieDetail.path,
      );

      await attempt(
        "playback",
        async () => {
          const info = await api.playback(sampleItem);
          results.push({
            capability: "playback",
            status: "ok",
            endpoint: contract.endpoints.playback.path,
            sample: {
              variants: info.variants.length,
              qualities: info.variants.map((v) => v.quality),
              subtitles: info.subtitles.map((s) => s.langName),
            },
          });
        },
        contract.endpoints.playback.path,
      );
    } else {
      results.push({
        capability: "details",
        status: "skipped",
        detail: "Search returned no items to probe details with.",
      });
      results.push({
        capability: "playback",
        status: "skipped",
        detail: "Search returned no items to probe playback with.",
      });
    }
  } catch (err) {
    results.push({
      capability: "details",
      status: "skipped",
      detail: err instanceof ZstError ? err.message : String(err),
    });
    results.push({
      capability: "playback",
      status: "skipped",
      detail: "Skipped because search failed.",
    });
  }

  return results;
}

export function formatCapabilityReport(results: CapabilityResult[]): string {
  const lines = results.map((r) => {
    const icon = r.status === "ok" ? "✅" : r.status === "skipped" ? "⏭️" : "❌";
    const endpoint = r.endpoint ? ` (${r.endpoint})` : "";
    const detail = r.detail ? ` — ${r.detail}` : "";
    return `${icon} ${r.capability}${endpoint}${detail}`;
  });
  return lines.join("\n");
}

export { loadContract };
