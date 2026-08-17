# Operations & deployment

## Requirements

| Component | Minimum | Notes |
| --- | --- | --- |
| Node.js | ≥ 20 | 22 recommended |
| PostgreSQL | ≥ 14 | Supabase works (`DATABASE_URL`) |
| Redis | ≥ 6 | managed Redis works (`REDIS_URL`) |
| FFmpeg + FFprobe | any recent | worker container includes it |
| Object storage | S3-compatible | Cloudflare R2 preferred; `local` driver for dev |

## Deployment targets

### Docker Compose (VPS)

```bash
cp .env.example .env   # fill in
docker compose up -d --build
docker compose logs -f bot worker
```

Restart policies and healthchecks are built in. PostgreSQL/Redis containers
are included for convenience; point `DATABASE_URL`/`REDIS_URL` at managed
services in production if you prefer.

### Render / Railway / generic PaaS

- Two services from the **same image** (set the build command `npm ci && npm run build`):
  1. **bot** — start command `node dist/src/server.js`, port 3000,
     env `BOT_MODE=webhook`, `TELEGRAM_WEBHOOK_URL=https://<your-host>`,
     `WEBHOOK_SECRET=<random>`.
  2. **worker** — start command `node dist/worker/mediaWorker.js`,
     needs FFmpeg (custom Dockerfile: `FROM node:22-alpine` + `apk add ffmpeg`).
- Managed Postgres (Supabase/Neon) + managed Redis (Upstash works with BullMQ
  if `maxRetriesPerRequest: null` is honored — it is).
- Object storage: Cloudflare R2 (S3 API) with `STORAGE_*` variables.

### Webhook vs polling

- `BOT_MODE=polling` — simplest; works behind NAT, on VPS without TLS.
- `BOT_MODE=webhook` — recommended on PaaS; the app serves
  `/webhook/<WEBHOOK_SECRET>` and calls `setWebhook` on startup.
  Only one deployment may run the bot at a time (either mode).

## Environment checklist

`TELEGRAM_BOT_TOKEN` · `ZST_API_BASE_URL` · `ZST_API_KEY` · `DATABASE_URL` ·
`REDIS_URL` · `STORAGE_DRIVER/STORAGE_*` · `ADMIN_TELEGRAM_IDS` ·
`BOT_MODE` + webhook vars (if webhook) · `LOG_LEVEL`.

Run the ZST contract check first:

```bash
npm run contract:check
```

## Health checks

| Endpoint | Meaning |
| --- | --- |
| `GET /health` | liveness — always 200 with per-component status |
| `GET /health/ready` | readiness — 503 while core dependencies are down |

Docker/PaaS healthchecks should point at `/health`; readiness gates at
`/health/ready`.

## Monitoring

Structured JSON logs (Pino) include `service`, `env`, `userId`/`telegramUserId`
where applicable, operation, duration and sanitized errors. Secrets are
redacted by construction (auth headers, keys, query strings).

Admin panel (`/admin`): users, searches, downloads, active/failed jobs,
queue length, storage usage, ZST latency, recent errors, FFmpeg presence.

## Day-2 operations

| Situation | Action |
| --- | --- |
| ZST temporarily down | automatic retries + backoff; users see the friendly unavailable message |
| A job failed permanently | `/admin` → retry via DB dedupe key (or `adminRetryJob`) |
| User stuck with active jobs | `/cancel` or admin cancel |
| Storage full of expired files | cleanup queue marks `EXPIRED`; purge via admin “Purge expired” |
| Bot misbehaving | `MAINTENANCE_MODE=true` (env) or admin toggle; normal users see maintenance notice |
| Token leaked / repo exposed | rotate bot token (BotFather `/revoke`) + ZST key; scrub history |

## Backups

- PostgreSQL: standard `pg_dump` (users/jobs/downloads/logs are small).
- Redis: sessions/caches are ephemeral by design; BullMQ queues can be
  exported if needed.
- Object storage: files are temporary by design (`MEDIA_FILE_TTL`) and can be
  regenerated on demand — no backup required.

## Upgrades

```bash
git pull && docker compose up -d --build
```

Migrations run automatically at startup (ordered, idempotent,
`schema_migrations`-tracked). Config changes via env need a container
recreate.
