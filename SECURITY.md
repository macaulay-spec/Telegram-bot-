# Security policy

## Secrets

- All credentials come from environment variables only (`.env` is gitignored).
- Never present in source code, logs, README, GitHub, Telegram messages or
  frontend code. Pino redacts tokens, api keys, passwords, auth headers and
  query strings by construction.
- If a secret is ever committed/pushed: rotate it immediately (BotFather
  `/revoke` for the bot token; regenerate the ZST API key) — deletion from git
  history is not enough.

## Media access policy

- Only media that the configured ZST API authorizes is ever retrieved,
  processed, transformed, cached or distributed.
- **Not implemented, by design:** DRM circumvention, CDN protection bypass,
  signed-URL cracking, authentication/paywall/CAPTCHA bypass, anti-hotlink
  bypass, arbitrary third-party scraping and arbitrary URL proxying.
- Temporary/signed URLs: respected, never permanently cached, re-requested
  when needed.

## Download endpoint (`GET /download/:token`)

- Tokens: 256-bit CSPRNG, stored as SHA-256 hashes, single-use-friendly,
  expiring (`DOWNLOAD_TOKEN_TTL`), bound to a specific media object and
  optionally a Telegram user, rate-limited per IP.
- Arbitrary-URL downloads are structurally impossible — the endpoint only
  resolves tokens to known storage keys.
- Raw storage credentials are never exposed to clients; S3 mode redirects to
  a freshly presigned URL.

## Abuse resistance

- Per-user search rate limits (10/min, 50/hour by default) + active-job caps.
- Per-IP download rate limit.
- Global ZST request pacing + Retry-After-aware backoff.
- Admin surface (`/admin`, maintenance mode) gated by `ADMIN_TELEGRAM_IDS`.
- Deep-link parameters strictly validated (`/^[A-Za-z0-9_-]{1,64}$/`).

## Input/output validation

- Every external API response is Zod-validated; failures are isolated and
  surfaced honestly — never propagated into internal state.
- User-facing text is HTML-escaped; internal errors never reach users.
- Query strings are never logged; message logs are truncated.

## Reporting

Report security issues privately to the repository owner. Do not open public
issues with live credentials, tokens or media URLs.
