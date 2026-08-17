# Architecture

## Process model

```
                         ┌──────────────────────────────┐
 Telegram Users ────────▶│  Bot Server (src/server.ts)  │
                         │  · grammY bot (poll/webhook) │
                         │  · Fastify HTTP API          │
                         │  · /health /health/ready     │
                         │  · /download/:token          │
                         │  · /webhook/<secret>         │
                         └──────────┬─────────┬─────────┘
                                    │         │
                          ┌─────────▼──┐  ┌───▼───────────────┐
                          │ PostgreSQL │  │ Redis             │
                          │ users      │  │ sessions (TTL)    │
                          │ searches   │  │ caches (TTL)      │
                          │ sessions   │  │ rate limits       │
                          │ media_jobs │  │ BullMQ queues     │
                          │ downloads  │  └───▲───────────────┘
                          │ msg logs   │      │
                          └────────────┘      │
                                    ┌─────────┴──────────────┐
                                    │ Media Worker           │
                                    │ (worker/mediaWorker.ts)│
                                    │  · media-processing    │
                                    │  · media-upload        │
                                    │  · cleanup (repeatable)│
                                    │  FFprobe/FFmpeg        │
                                    └──────────┬─────────────┘
                                               ▼
                                   S3-compatible storage (R2)
                                               │
                                               ▼
                                   Telegram file (≤50 MB) or
                                   /download/:token (secure URL)
```

**Two processes, one image.** The bot server never runs FFmpeg; the worker
never handles Telegram updates. `ENTRYPOINT_TARGET` selects the entrypoint.

## Layers

| Layer | Path | Responsibility |
| --- | --- | --- |
| Config | `src/config/env.ts` | Zod-validated environment; fail-fast on bad config |
| Logging | `src/logger.ts` | Pino structured logs, redaction of all secrets |
| Database | `src/database/` | pg pool, ordered SQL migrations, degraded-mode queries |
| ZST adapter | `src/services/zst/` | contract → client → schemas → mapper → services |
| Cache/state | `src/services/cache/` | Redis sessions (15 min TTL), TTL cache, rate limits |
| Queue | `src/services/queue/` | BullMQ queues + deterministic dedupe job ids |
| Storage | `src/services/storage/` | S3-compatible + local drivers |
| Media | `src/services/media/` | FFprobe inspection, remux/transcode, pipeline |
| Jobs | `src/services/jobs/` | media_jobs persistence & statuses |
| Downloads | `src/services/downloads/` | secure token issuance/validation |
| Delivery | `src/services/delivery/` | Telegram vs secure-URL decision |
| Admin | `src/services/admin/` | stats + control actions |
| Bot | `src/bot/` | grammY: commands, callbacks, keyboards, flows |
| HTTP | `src/server.ts` | Fastify API + health + download endpoint |
| Worker | `worker/mediaWorker.ts` | queue consumers + housekeeping |

## Key design decisions

### ZST adapter isolation
The rest of the app only ever sees domain types (`MediaItem`,
`MediaDetails`, `PlaybackInfo`, …). Raw API JSON is Zod-validated and mapped
in one place. Provider differences are confined to `contract.ts` +
`schemas.ts` + `mapper.ts`.

### Deterministic deduplication
BullMQ job id = `media:{mediaId}:{season}:{episode}:{quality}:{subtitle}:{cfgHash}`.
Identical requests reuse the pending job; identical READY output is reused.
The config hash means a config change automatically invalidates old output.

### Never process in handlers
Telegram handlers only read/write Redis sessions, query the DB and enqueue
jobs — they return in milliseconds. All FFmpeg work happens in the worker.

### Temporary URLs are sacred
ZST signed/playback URLs are never cached or stored. The download flow
re-fetches playback at each step; the worker re-resolves fresh URLs at
execution time and the payload copy is only a seconds-scale fallback.

### Honest degradation
If PostgreSQL/Redis/ZST is down the bot keeps running:
- DB/Redis down → sessions/caches/rate limits degrade to no-ops
- ZST down → typed errors → friendly messages + retries with backoff
- Queue down → download requests are refused honestly

### Recovery & 24/7 operation
- Server restart → sessions (Redis) & jobs (DB + BullMQ) survive; polling
  resumes; `drop_pending_updates: false` avoids losing updates.
- Worker restart → BullMQ persists jobs with retry/backoff; failed jobs are
  visible in DB and retryable from the admin panel.
- Graceful shutdown → `SIGTERM` stops the bot, closes queues/DB/Redis cleanly.

## Database schema

`users`, `searches`, `sessions`, `media_jobs` (status machine:
QUEUED → FETCHING → INSPECTING → PROCESSING → EMBEDDING_SUBTITLE →
UPLOADING → READY / FAILED / EXPIRED / CANCELLED), `downloads`
(SHA-256 token hashes, expiry), `message_logs` (in/out, errors),
`schema_migrations`.

## Rate limits

- Search: per-user 10/min + 50/hour (configurable)
- Active media jobs: per-user (configurable, default 2)
- Download endpoint: per-IP (configurable)
- ZST API: global minimum interval + Retry-After-aware backoff
