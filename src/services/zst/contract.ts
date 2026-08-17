/**
 * ZST API contract — THE single source of truth for endpoint paths and
 * parameters. Everything the adapter calls is defined here and can be
 * overridden at runtime with the ZST_ENDPOINTS_JSON env var, so adapting
 * to the real ZST documentation never requires code changes.
 *
 * ⚠️ STATUS: the official ZST documentation (zstlabs.cyou) did not resolve
 * at build time. The default paths below are grounded in the publicly
 * documented Moviebox API family and are explicitly marked as UNCONFIRMED.
 * Every response is strictly Zod-validated at runtime; anything that does
 * not match is surfaced as a validation failure — nothing is fabricated.
 *
 * Run `npm run contract:check` once the real ZST docs are available to
 * verify each endpoint and print the exact overrides to apply.
 */

import { env } from "../../config/env.js";
import { z } from "zod";

export type EndpointSource =
  | "zst-docs" // confirmed from official ZST documentation
  | "moviebox-family-reference" // documented Moviebox API family (reference only)
  | "unconfirmed"; // placeholder — must be confirmed before use

export interface EndpointDef {
  method: "GET" | "POST";
  /** path with optional {placeholders} filled by the callers */
  path: string;
  source: EndpointSource;
  note?: string;
}

export interface ZstContract {
  baseUrl: string;
  apiKey: string | null;
  /** API key as query parameter, e.g. "api_key" */
  apiKeyQueryParam: string | null;
  /** API key as header, e.g. "X-Api-Key" */
  apiKeyHeader: string | null;
  /** Bearer prefix: if true, header is "Authorization: Bearer <key>" */
  bearerAuth: boolean;
  endpoints: {
    search: EndpointDef;
    trending: EndpointDef;
    latest: EndpointDef;
    movieDetail: EndpointDef;
    seriesDetail: EndpointDef;
    seasons: EndpointDef | null;
    episodes: EndpointDef | null;
    playback: EndpointDef;
    subtitles: EndpointDef | null;
  };
  params: {
    query: string;
    page: string;
    perPage: string;
    subjectType: string;
    subjectId: string;
    detailPath: string;
    season: string;
    episode: string;
  };
  /** envelope wrapper for list endpoints, e.g. "data" */
  responseEnvelope: string | null;
}

export const defaultContract: ZstContract = {
  baseUrl: (env.ZST_API_BASE_URL ?? "").replace(/\/+$/, ""),
  apiKey: env.ZST_API_KEY || null,
  apiKeyQueryParam: "api_key",
  apiKeyHeader: "x-api-key",
  bearerAuth: false,
  endpoints: {
    // Moviebox-family reference (FastAPI proxy docs): GET /search?q={query}
    search: {
      method: "GET",
      path: "/search",
      source: "moviebox-family-reference",
      note: "q={query}&page={page}&perPage={perPage}&type={subjectType}",
    },
    // Moviebox-family reference: GET /home/trending
    trending: {
      method: "GET",
      path: "/home/trending",
      source: "moviebox-family-reference",
    },
    // Unconfirmed — no public family endpoint maps cleanly to "latest".
    latest: {
      method: "GET",
      path: "/latest",
      source: "unconfirmed",
      note: "Confirm the real 'latest' endpoint in the ZST docs.",
    },
    // Moviebox-family reference: GET /detail/{detailPath}?id={subjectId}
    movieDetail: {
      method: "GET",
      path: "/detail/{detailPath}",
      source: "moviebox-family-reference",
      note: "id={subjectId}",
    },
    seriesDetail: {
      method: "GET",
      path: "/detail/{detailPath}",
      source: "moviebox-family-reference",
      note: "id={subjectId}",
    },
    seasons: null, // expected to be embedded in series detail responses
    episodes: null, // expected to be embedded in series detail responses
    // Moviebox-family reference: GET /api/stream/{id}?detail_path={detailPath}
    playback: {
      method: "GET",
      path: "/api/stream/{subjectId}",
      source: "moviebox-family-reference",
      note: "detail_path={detailPath}",
    },
    subtitles: null, // expected to be embedded in the playback response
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

const overrideSchema = z.object({
  apiKeyQueryParam: z.string().nullable().optional(),
  apiKeyHeader: z.string().nullable().optional(),
  bearerAuth: z.boolean().optional(),
  endpoints: z
    .object({
      search: endpointDefSchema().optional(),
      trending: endpointDefSchema().optional(),
      latest: endpointDefSchema().nullable().optional(),
      movieDetail: endpointDefSchema().optional(),
      seriesDetail: endpointDefSchema().optional(),
      seasons: endpointDefSchema().nullable().optional(),
      episodes: endpointDefSchema().nullable().optional(),
      playback: endpointDefSchema().optional(),
      subtitles: endpointDefSchema().nullable().optional(),
    })
    .optional(),
  params: z
    .object({
      query: z.string().optional(),
      page: z.string().optional(),
      perPage: z.string().optional(),
      subjectType: z.string().optional(),
      subjectId: z.string().optional(),
      detailPath: z.string().optional(),
      season: z.string().optional(),
      episode: z.string().optional(),
    })
    .optional(),
  responseEnvelope: z.string().nullable().optional(),
});

function endpointDefSchema(): z.ZodType<EndpointDef> {
  return z
    .object({
      method: z.enum(["GET", "POST"]),
      path: z.string().min(1),
      source: z.enum(["zst-docs", "moviebox-family-reference", "unconfirmed"]),
      note: z.string().optional(),
    })
    .strict();
}

export function loadContract(): ZstContract {
  const contract: ZstContract = structuredClone(defaultContract);
  contract.baseUrl = (env.ZST_API_BASE_URL ?? "").replace(/\/+$/, "");
  contract.apiKey = env.ZST_API_KEY || null;

  // Read the override live from process.env so tests/tools can re-load.
  const rawOverride = process.env.ZST_ENDPOINTS_JSON?.trim();
  if (rawOverride) {
    const parsed = overrideSchema.safeParse(JSON.parse(rawOverride));
    if (!parsed.success) {
      throw new Error(
        `ZST_ENDPOINTS_JSON is invalid: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`,
      );
    }
    const o = parsed.data;
    if (o.apiKeyQueryParam !== undefined) contract.apiKeyQueryParam = o.apiKeyQueryParam;
    if (o.apiKeyHeader !== undefined) contract.apiKeyHeader = o.apiKeyHeader;
    if (o.bearerAuth !== undefined) contract.bearerAuth = o.bearerAuth;
    if (o.responseEnvelope !== undefined) contract.responseEnvelope = o.responseEnvelope;
    if (o.params) Object.assign(contract.params, o.params);
    if (o.endpoints) {
      for (const key of Object.keys(o.endpoints) as (keyof typeof o.endpoints)[]) {
        const value = o.endpoints[key];
        if (value === undefined) continue;
        if (value === null) {
          (contract.endpoints as Record<string, unknown>)[key] = null;
        } else {
          (contract.endpoints as Record<string, unknown>)[key] = value;
        }
      }
    }
  }
  return contract;
}

export function isContractConfigured(contract: ZstContract): boolean {
  return Boolean(contract.baseUrl);
}
