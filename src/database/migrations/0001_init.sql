-- MovieBox Telegram Bot — initial schema

CREATE TABLE IF NOT EXISTS users (
  id                BIGSERIAL PRIMARY KEY,
  telegram_user_id  BIGINT NOT NULL UNIQUE,
  username          TEXT,
  first_name        TEXT,
  last_name         TEXT,
  is_admin          BOOLEAN NOT NULL DEFAULT FALSE,
  is_banned         BOOLEAN NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS searches (
  id                BIGSERIAL PRIMARY KEY,
  user_id           BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  query             TEXT NOT NULL,
  result_count      INTEGER NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_searches_user_created ON searches (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS sessions (
  id                BIGSERIAL PRIMARY KEY,
  telegram_user_id  BIGINT NOT NULL,
  state             JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (telegram_user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS media_jobs (
  id                UUID PRIMARY KEY,
  user_id           BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_id          TEXT NOT NULL,
  media_type        TEXT NOT NULL CHECK (media_type IN ('movie', 'series')),
  title             TEXT NOT NULL,
  season            INTEGER,
  episode           INTEGER,
  quality           TEXT NOT NULL DEFAULT '',
  subtitle          TEXT NOT NULL DEFAULT '',
  status            TEXT NOT NULL DEFAULT 'QUEUED'
                    CHECK (status IN ('QUEUED','FETCHING','INSPECTING','PROCESSING',
                                      'EMBEDDING_SUBTITLE','UPLOADING','READY','FAILED',
                                      'EXPIRED','CANCELLED')),
  dedupe_key        TEXT NOT NULL,
  error             TEXT,
  progress          INTEGER NOT NULL DEFAULT 0,
  size_bytes        BIGINT,
  storage_key       TEXT,
  download_id       BIGINT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at        TIMESTAMPTZ,
  finished_at       TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_media_jobs_user ON media_jobs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_jobs_status ON media_jobs (status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_media_jobs_dedupe ON media_jobs (dedupe_key);

CREATE TABLE IF NOT EXISTS downloads (
  id                BIGSERIAL PRIMARY KEY,
  job_id            UUID REFERENCES media_jobs(id) ON DELETE SET NULL,
  telegram_user_id  BIGINT,
  token_hash        TEXT NOT NULL UNIQUE,
  storage_key       TEXT NOT NULL,
  media_id          TEXT NOT NULL,
  title             TEXT NOT NULL,
  quality           TEXT NOT NULL DEFAULT '',
  subtitle          TEXT NOT NULL DEFAULT '',
  size_bytes        BIGINT,
  expires_at        TIMESTAMPTZ NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_accessed_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_downloads_token ON downloads (token_hash);
CREATE INDEX IF NOT EXISTS idx_downloads_expiry ON downloads (expires_at);

CREATE TABLE IF NOT EXISTS message_logs (
  id                BIGSERIAL PRIMARY KEY,
  telegram_user_id  BIGINT,
  chat_id           BIGINT,
  direction         TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  kind              TEXT NOT NULL,
  text              TEXT,
  error             TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_message_logs_user ON message_logs (telegram_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_message_logs_error ON message_logs (error) WHERE error IS NOT NULL;
