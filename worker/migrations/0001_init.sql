-- RELAY schema v1. Single-owner app: no users table; one owner authenticates.

-- Owner sessions. Only a SHA-256 of the session token is stored.
CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,
  created_at   TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  user_agent   TEXT NOT NULL DEFAULT ''
);

-- Fixed-window rate limiting (login attempts, asks, ingest).
CREATE TABLE rate_limits (
  bucket       TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, window_start)
);

-- Research source registry + per-source checkpoints and health.
CREATE TABLE sources (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  homepage       TEXT NOT NULL,
  feed_url       TEXT,
  fetch          TEXT NOT NULL CHECK (fetch IN ('atom','rss','routine')),
  categories     TEXT NOT NULL,            -- JSON array of category ids
  kind           TEXT NOT NULL,
  reliability    TEXT NOT NULL,
  release_filter TEXT NOT NULL DEFAULT 'all',
  enabled        INTEGER NOT NULL DEFAULT 1,
  custom         INTEGER NOT NULL DEFAULT 0, -- added by the owner in settings
  etag           TEXT,
  last_modified  TEXT,
  last_guid      TEXT,                      -- newest entry seen (checkpoint)
  last_checked_at TEXT,
  last_ok_at     TEXT,
  last_status    TEXT,                      -- ok | not-modified | error
  last_error     TEXT,
  fail_count     INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT                      -- retry backoff for failing sources
);

-- Items: one row per canonical URL across all categories (cross-category dedupe).
CREATE TABLE items (
  id             TEXT PRIMARY KEY,          -- sha256(canonical_url)[0:32]
  canonical_url  TEXT NOT NULL UNIQUE,
  title          TEXT NOT NULL,
  title_norm     TEXT NOT NULL,             -- lower-case, for near-duplicate checks
  categories     TEXT NOT NULL,             -- JSON array
  primary_category TEXT NOT NULL,
  published_at   TEXT,
  date_verified  INTEGER NOT NULL DEFAULT 0,
  status         TEXT NOT NULL,             -- released|preview|announced|rumor|unverified
  summarized     INTEGER NOT NULL DEFAULT 0,
  what_changed   TEXT,
  why_it_matters TEXT,
  practical      TEXT NOT NULL DEFAULT '[]',
  try_this       TEXT,
  hardware       TEXT,                      -- JSON or NULL
  pricing        TEXT NOT NULL DEFAULT 'unknown',
  runs_locally   INTEGER,                   -- 1/0/NULL
  fits_gpu       TEXT NOT NULL DEFAULT 'unknown',
  sources        TEXT NOT NULL,             -- JSON array of SourceRef
  demos          TEXT NOT NULL DEFAULT '[]',
  significance   INTEGER NOT NULL DEFAULT 0,
  origin         TEXT NOT NULL CHECK (origin IN ('research','feed','seed','fixture')),
  edition_date   TEXT NOT NULL,
  source_id      TEXT,                      -- feed source that first produced it
  first_seen_at  TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE INDEX items_edition ON items (edition_date, significance DESC);
CREATE INDEX items_category ON items (primary_category, published_at DESC);
CREATE INDEX items_seen ON items (first_seen_at DESC);

-- Full-text search over item text (external content table).
CREATE VIRTUAL TABLE items_fts USING fts5(
  title, what_changed, why_it_matters, body,
  content='', tokenize='porter unicode61'
);
CREATE TABLE items_fts_map (rowid INTEGER PRIMARY KEY, item_id TEXT NOT NULL UNIQUE);

-- Owner's per-item state; synchronised across devices.
CREATE TABLE item_state (
  item_id       TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  read_at       TEXT,
  saved_at      TEXT,
  read_later_at TEXT,
  updated_at    TEXT NOT NULL
);

-- Daily editions (one per IST date). Previous editions are never overwritten
-- by a failed run: a failed run is recorded in runs only.
CREATE TABLE editions (
  date          TEXT PRIMARY KEY,
  issue         INTEGER NOT NULL UNIQUE,
  published_at  TEXT NOT NULL,
  model         TEXT NOT NULL,
  origin        TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('complete','partial','failed')),
  lead_ids      TEXT NOT NULL DEFAULT '[]',
  new_count     INTEGER NOT NULL DEFAULT 0,
  suggested     TEXT NOT NULL DEFAULT '[]',
  notes         TEXT NOT NULL DEFAULT ''
);

-- Per-category scan result for each edition: distinguishes "quiet" from "failed".
CREATE TABLE category_scans (
  edition_date  TEXT NOT NULL,
  category      TEXT NOT NULL,
  state         TEXT NOT NULL CHECK (state IN ('updates','quiet','partial','failed','not-scanned')),
  note          TEXT NOT NULL DEFAULT '',
  failed_sources TEXT NOT NULL DEFAULT '[]',
  item_count    INTEGER NOT NULL DEFAULT 0,
  checked_at    TEXT NOT NULL,
  PRIMARY KEY (edition_date, category)
);

-- Every research or collector run, successful or not.
CREATE TABLE runs (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('routine','feed','seed')),
  edition_date TEXT NOT NULL,
  started_at   TEXT NOT NULL,
  finished_at  TEXT,
  status       TEXT NOT NULL CHECK (status IN ('running','ok','partial','failed')),
  stats        TEXT NOT NULL DEFAULT '{}',
  error        TEXT
);
CREATE INDEX runs_started ON runs (started_at DESC);

-- Category preferences.
CREATE TABLE category_prefs (
  category  TEXT PRIMARY KEY,
  followed  INTEGER NOT NULL DEFAULT 1,
  favorite  INTEGER NOT NULL DEFAULT 0
);

-- Key/value owner settings: watchlist, last_visit_at, profile, etc.
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Assistant questions (asynchronous jobs).
CREATE TABLE jobs (
  id            TEXT PRIMARY KEY,
  thread_id     TEXT NOT NULL,
  question      TEXT NOT NULL,
  article_id    TEXT,
  category      TEXT,
  context       TEXT NOT NULL DEFAULT '{}',
  dedupe_key    TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('queued','dispatching','researching','answered','failed','timeout')),
  mode          TEXT NOT NULL,
  nonce_hash    TEXT,                       -- single-use callback secret (hash)
  session_url   TEXT,
  answer        TEXT,
  citations     TEXT NOT NULL DEFAULT '[]',
  uncertainty   TEXT,
  model         TEXT,
  error         TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  deadline_at   TEXT NOT NULL
);
CREATE INDEX jobs_status ON jobs (status, created_at);
CREATE INDEX jobs_thread ON jobs (thread_id, created_at);
CREATE INDEX jobs_dedupe ON jobs (dedupe_key, created_at);

-- Web Push subscriptions (one per device).
CREATE TABLE push_subscriptions (
  endpoint    TEXT PRIMARY KEY,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  last_ok_at  TEXT,
  fail_count  INTEGER NOT NULL DEFAULT 0
);

-- In-app notification inbox.
CREATE TABLE notifications (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,                -- edition | watchlist | answer | system
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  link        TEXT,
  created_at  TEXT NOT NULL,
  read_at     TEXT
);
CREATE INDEX notifications_created ON notifications (created_at DESC);
