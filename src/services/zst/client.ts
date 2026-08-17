/**
 * Low-level ZST HTTP client.
 *
 * Responsibilities:
 *  - attach auth (query param or header) from the contract
 *  - timeouts, retries with exponential backoff, Retry-After respect
 *  - minimum-interval pacing between calls (protects ZST rate limits)
 *  - normalize every failure into a typed ZstError
 *
 * It never interprets payloads — callers validate responses with Zod.
 */

import { env } from "../../config/env.js";
import { logger } from "../../logger.js";
import { ZstError } from "./types.js";
import { ZstContract } from "./contract.js";

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

/**
 * URLs may carry the API key (or signed tokens) in the query string.
 * Logs only ever see origin + path — never query parameters.
 */
function safeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return url.replace(/\?.*$/, "");
  }
}

export class ZstClient {
  private lastRequestAt = 0;
  private inflight = Promise.resolve();

  constructor(private readonly contract: ZstContract) {}

  get isConfigured(): boolean {
    return Boolean(this.contract.baseUrl);
  }

  /**
   * Canonical placeholder/param keys ({subjectId}, {detailPath}, {season},
   * {episode}) map onto the provider's real query-param names from the
   * contract. Any other key is passed through as-is.
   */
  private queryParamName(key: string): string {
    switch (key) {
      case "subjectId":
        return this.contract.params.subjectId;
      case "detailPath":
        return this.contract.params.detailPath;
      case "season":
        return this.contract.params.season;
      case "episode":
        return this.contract.params.episode;
      default:
        return key;
    }
  }

  /** Build a URL from a path + params, filling {placeholders} and applying auth. */
  buildUrl(pathTemplate: string, params: Record<string, string | number | null | undefined>): string {
    let path = pathTemplate;
    for (const [key, value] of Object.entries(params)) {
      if (value === null || value === undefined) continue;
      const placeholder = `{${key}}`;
      if (path.includes(placeholder)) {
        path = path.replaceAll(placeholder, encodeURIComponent(String(value)));
      }
    }
    const url = new URL(`${this.contract.baseUrl}${path}`);
    for (const [key, value] of Object.entries(params)) {
      if (value === null || value === undefined) continue;
      if (pathTemplate.includes(`{${key}}`)) continue; // already a path placeholder
      url.searchParams.set(this.queryParamName(key), String(value));
    }
    if (this.contract.apiKey && this.contract.apiKeyQueryParam) {
      url.searchParams.set(this.contract.apiKeyQueryParam, this.contract.apiKey);
    }
    return url.toString();
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = {
      accept: "application/json",
      "user-agent": "moviebox-telegram-bot/1.0",
    };
    if (this.contract.apiKey && this.contract.apiKeyHeader) {
      if (this.contract.bearerAuth) {
        headers["authorization"] = `Bearer ${this.contract.apiKey}`;
      } else {
        headers[this.contract.apiKeyHeader.toLowerCase()] = this.contract.apiKey;
      }
    }
    return headers;
  }

  /**
   * Perform a GET/POST against the ZST API with pacing, retries and backoff.
   * Returns the raw parsed JSON (unknown) — callers must validate.
   *
   * Requests are serialized on an internal promise chain so that we never
   * exceed ZST_MIN_INTERVAL_MS between calls. Retries happen inside a single
   * queued attempt (never re-entering the chain — that would deadlock).
   */
  async request(
    method: "GET" | "POST",
    pathTemplate: string,
    params: Record<string, string | number | null | undefined> = {},
    body?: unknown,
    retries = 3,
  ): Promise<unknown> {
    const attempt = () => this.performAttempt(method, pathTemplate, params, body, retries);
    const result = this.inflight.then(attempt, attempt);
    this.inflight = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async performAttempt(
    method: "GET" | "POST",
    pathTemplate: string,
    params: Record<string, string | number | null | undefined>,
    body: unknown,
    retries: number,
  ): Promise<unknown> {
    if (!this.contract.baseUrl) {
      throw new ZstError("ZST API is not configured (ZST_API_BASE_URL)", "NOT_CONFIGURED", false);
    }

    // Pace: never exceed ZST_MIN_INTERVAL_MS between calls.
    const wait = env.ZST_MIN_INTERVAL_MS - (Date.now() - this.lastRequestAt);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.lastRequestAt = Date.now();

    const url = this.buildUrl(pathTemplate, params);

    for (let attempt = 0; ; attempt++) {
      const started = Date.now();
      let response: Response;
      try {
        response = await fetch(url, {
          method,
          headers: this.headers(),
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(env.ZST_TIMEOUT_MS),
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (attempt < retries) {
          const delay = this.backoffDelay(attempt, null);
          logger.warn({ url: safeUrl(url), err: message, delay }, "ZST request failed — retrying");
          await new Promise((r) => setTimeout(r, delay));
          continue;
        }
        throw new ZstError("ZST API is unreachable", "UNAVAILABLE", true);
      }

      const duration = Date.now() - started;

      if (response.status === 401 || response.status === 403) {
        throw new ZstError("ZST API rejected the credentials", "UNAUTHORIZED", false);
      }
      if (response.status === 404) {
        throw new ZstError("Not found on the ZST API", "NOT_FOUND", false);
      }
      if (response.status === 429 || RETRYABLE_STATUS.has(response.status)) {
        const retryAfter = Number(response.headers.get("retry-after") ?? "0");
        if (attempt < retries) {
          const delay = this.backoffDelay(attempt, retryAfter);
          logger.warn({ url: safeUrl(url), status: response.status, delay }, "ZST API rate-limited/5xx — backing off");
          await new Promise((r) => setTimeout(r, delay));
          continue;
        }
        throw new ZstError("ZST API rate limit exceeded", "RATE_LIMITED", true);
      }
      if (!response.ok) {
        throw new ZstError(`ZST API returned HTTP ${response.status}`, "UNAVAILABLE", true);
      }

      const text = await response.text();
      logger.debug({ url: safeUrl(url), status: response.status, duration }, "ZST request");
      if (!text) return null;
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new ZstError("ZST API returned non-JSON data", "VALIDATION_FAILED", false);
      }
    }
  }

  private backoffDelay(attempt: number, retryAfterSeconds: number | null): number {
    if (retryAfterSeconds && retryAfterSeconds > 0) {
      return Math.min(retryAfterSeconds * 1000, 30_000);
    }
    return Math.min(250 * 2 ** attempt + Math.random() * 200, 10_000);
  }
}
