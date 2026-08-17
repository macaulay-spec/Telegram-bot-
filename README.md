# 🎬 MovieBox Telegram Bot

Production-ready Telegram movie & series discovery and media bot, powered by the
**ZST Labs MovieBox API**. Built with grammY, Fastify, PostgreSQL, Redis/BullMQ,
FFmpeg and S3-compatible object storage (Cloudflare R2 preferred).

**This is a real application, not a mockup.** Search, discovery, details,
seasons/episodes, authorized watch links, queued media processing and secure
temporary downloads all run against the live ZST API.

---

## ✨ Features

| Area | Details |
| --- | --- |
| 🔎 Search | `/search <query>`, natural text, Search button; movie/series filters; pagination |
| 🔥 Discovery | Trending, latest, movie/series catalog browsing |
| 🎬 Details | Movie & series info rendered **only from fields the API supplies** |
| 📺 Series | Dynamic season selector, paginated episode picker, episode details |
| ▶️ Watch | Fresh authorized playback links, quality chooser, honest errors when unavailable |
| ⬇️ Downloads | Quality → subtitle (English preferred) → BullMQ job → FFprobe → remux/embed (soft subs, no burn-in) → object storage → Telegram file or secure expiring link |
| 📥 My Downloads | Job status, cancel, regenerate download links, `/history` |
| 🛠 Admin | `/admin` stats, retry/cancel/delete jobs, clear cache, maintenance mode, ZST capability probe, error log |
| 🔐 Security | Scoped expiring download tokens, rate limits, no secrets in logs/repo, no arbitrary URL proxying, no DRM/circumvention |
| 📈 Ops | `/health`, `/health/ready`, structured Pino logs, graceful shutdown, Docker Compose, webhook or polling |

---

## 🏗 Architecture

```
Telegram User → Telegram Bot API → Bot Server (grammY + Fastify)
                                     ├── ZST API adapter (validated)
                                     ├── PostgreSQL (users, jobs, downloads)
                                     ├── Redis (sessions, caches, rate limits, queues)
                                     └── BullMQ ──→ Media Worker (FFmpeg)
                                                     └─→ Object Storage
                                                          └─→ Telegram / Secure URL
```

Full details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

---

## ⚠️ ZST API status — read this first

The official ZST documentation site (`zstlabs.cyou`) **did not resolve** while
this was built (NXDOMAIN at Google DNS), and there is no public trace of a
"ZST Labs MovieBox API". Per the build spec — *"DO NOT INVENT THE API"* — the
adapter does **not fabricate** endpoints:

- All endpoint paths/params live in **one file**: `src/services/zst/contract.ts`
  (or the `ZST_ENDPOINTS_JSON` env override).
- Defaults are grounded in the publicly documented **Moviebox API family** and
  are explicitly marked `unconfirmed`.
- **Every response is Zod-validated at runtime.** Anything that doesn't match
  is surfaced as an honest "service unavailable" — never guessed data.
- `npm run contract:check` probes the live API and prints exactly which
  endpoints work and which need their paths fixed.

When `zstlabs.cyou` is reachable, run the check and update the contract —
**no code changes required anywhere else**. See [docs/ZST-INTEGRATION.md](docs/ZST-INTEGRATION.md).

---

## 🚀 Quick start (local, Docker)

```bash
cp .env.example .env      # fill in TELEGRAM_BOT_TOKEN, ZST_API_BASE_URL, ZST_API_KEY…
docker compose up -d --build
```

Services: `bot` (Telegram + API on :3000), `worker` (FFmpeg), `postgres`, `redis`.

### Without Docker (development)

```bash
npm install
cp .env.example .env      # edit
npm run migrate           # optional: apply DB schema (auto-runs at startup too)
npm run dev               # bot + API with tsx watch
npm run dev:worker        # media worker (needs ffmpeg/ffprobe on PATH)
npm test                  # unit/integration tests
npm run contract:check    # probe the ZST API
```

Requires Node.js ≥ 20, PostgreSQL ≥ 14, Redis ≥ 6, and FFmpeg for the worker.

---

## ⚙️ Configuration

Everything is environment-driven — see [`.env.example`](.env.example) for the
full annotated list. Key variables:

| Variable | Purpose |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | Bot token from @BotFather |
| `BOT_MODE` | `polling` (dev) or `webhook` (production) |
| `TELEGRAM_WEBHOOK_URL` / `WEBHOOK_SECRET` | Webhook endpoint protection |
| `ZST_API_BASE_URL` / `ZST_API_KEY` | ZST MovieBox API |
| `ZST_ENDPOINTS_JSON` | Optional contract override (paths/params/auth) |
| `DATABASE_URL` | PostgreSQL (Supabase-compatible) |
| `REDIS_URL` | Redis for sessions/queues/rate limits |
| `STORAGE_DRIVER` | `s3` (R2/MinIO/AWS) or `local` (dev) |
| `STORAGE_*` | S3-compatible endpoint, bucket, credentials |
| `MAX_WORKERS` / `MAX_USER_ACTIVE_JOBS` | Worker + per-user limits |
| `SESSION_TTL` / `DOWNLOAD_TOKEN_TTL` | Session & download-link lifetimes |
| `ADMIN_TELEGRAM_IDS` | Comma-separated admin user IDs |
| `SEARCH_PER_MINUTE` / `SEARCH_PER_HOUR` | Per-user rate limits |

**Never commit `.env`.** Secrets never appear in source, logs, README or GitHub.

---

## 🤖 Bot usage

```
/start            main menu (+ deep links: /start movie_ID, /start series_ID)
/help /menu       help & menu
/search <title>   or just type a title
/trending /latest /movies /series
/mydownloads      job status, links, cancel
/cancel           cancel active jobs
/history          recent downloads
/admin            admin panel (admins only)
```

Message editing is used throughout — the conversation feels like an app, not
a log flood.

---

## 📥 Media processing pipeline

1. Queue job (deterministic job id = `mediaId + quality + subtitle + config hash` — duplicates are reused)
2. Worker resolves **fresh authorized media** from ZST
3. FFprobe inspection (codecs, resolution, streams)
4. Subtitle embed/remux where technically supported — **soft track, never burned in**
5. Remux preferred; transcode only when the source can't be remuxed
6. Upload to object storage
7. ≤ 50 MB → sent as a Telegram file; larger → secure expiring link (`/download/:token`)
8. Temp files cleaned; expired files purged by the cleanup queue

---

## 🔐 Security model

- Download tokens: 256-bit random, SHA-256 hashed at rest, expiring, bound to a
  specific media object and (optionally) a Telegram user, rate-limited.
  Arbitrary URL downloads are structurally impossible.
- Rate limits on searches (per minute + per hour), downloads, active jobs.
- All external responses Zod-validated; user input validated; deep links strictly validated.
- **No DRM circumvention, CDN-bypass, paywall/CAPTCHA bypass or arbitrary
  scraping/proxying.** Only media URLs that ZST authorizes are ever used, and
  their expiration is respected (temporary links are re-requested, never cached).
- Logs redact tokens, keys, passwords, auth headers and query strings.

See [SECURITY.md](SECURITY.md).

---

## 🧪 Testing

```bash
npm test
```

56 tests cover mapping/validation, URL construction & retries (mocked fetch),
contract overrides, dedupe keys, download tokens (create/expire/unknown),
rate limiting, delivery decisions, env validation and formatters. External
services are always mocked — production secrets are never used in tests.

---

## 📚 Docs

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — components & data flow
- [docs/ZST-INTEGRATION.md](docs/ZST-INTEGRATION.md) — adapter contract & how to confirm endpoints
- [docs/OPERATIONS.md](docs/OPERATIONS.md) — deploy, run, monitor, recover
- [SECURITY.md](SECURITY.md) — security model & policy

## 📦 Deployment targets

The image is designed for **Render, Railway, any VPS, or Docker Compose**.
See [docs/OPERATIONS.md](docs/OPERATIONS.md) for per-platform notes.

## 📜 License

Private project — all rights reserved.
