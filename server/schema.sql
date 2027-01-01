-- D1 schema.
--
-- Applied with:
--   wrangler d1 execute DB --file server/schema.sql
--
-- Two things drive the shape. The blocklist delta is the highest-volume read
-- and is a filter on `changed_at`, so that column is indexed and the route is
-- edge-cacheable. Everything else is small and keyed by id.
--
-- `version` is a single monotonic counter shared by the whole blocklist, kept
-- in its own table because SQLite has no sequences and the delta contract
-- depends on it never going backwards.

CREATE TABLE IF NOT EXISTS accounts (
  account_key TEXT PRIMARY KEY,
  -- SHA-256 of the bearer token. The token itself is shown once, at creation.
  token_hash  TEXT NOT NULL UNIQUE,
  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS accounts_token ON accounts (token_hash);

CREATE TABLE IF NOT EXISTS blocklist (
  account_id       TEXT PRIMARY KEY,
  platform         TEXT NOT NULL,
  reason           TEXT NOT NULL,
  added_at         TEXT NOT NULL,
  evidence         TEXT NOT NULL,
  handle_at_listing TEXT,
  -- The blocklist version at which this entry last changed. Deltas filter on it.
  changed_at       INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS blocklist_changed ON blocklist (changed_at);

-- Tombstones, so a client that already has an entry learns it was delisted.
-- Expire on the same clock as entries: a client stale enough to have missed a
-- removal this old has already pruned the entry itself on age.
CREATE TABLE IF NOT EXISTS removals (
  account_id TEXT PRIMARY KEY,
  version    INTEGER NOT NULL,
  at         TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS removals_version ON removals (version);

-- Contributed evidence awaiting human review. Observations are a JSON array
-- rather than a child table: they are read and written whole, capped at 20, and
-- never queried across candidates.
CREATE TABLE IF NOT EXISTS candidates (
  account_id      TEXT PRIMARY KEY,
  platform        TEXT NOT NULL,
  handle_at_report TEXT,
  observations    TEXT NOT NULL DEFAULT '[]',
  status          TEXT NOT NULL DEFAULT 'queued',
  first_seen_at   TEXT NOT NULL,
  last_seen_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS candidates_status ON candidates (status);

-- Unauthenticated reports. Kept separate from contributions because a user who
-- never enabled grading has no account and therefore cannot contribute, but
-- should still be able to flag something.
CREATE TABLE IF NOT EXISTS reports (
  account_id       TEXT PRIMARY KEY,
  platform         TEXT NOT NULL,
  handle_at_report TEXT,
  count            INTEGER NOT NULL DEFAULT 1,
  first_reported_at TEXT NOT NULL,
  last_reported_at TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'queued'
);

CREATE INDEX IF NOT EXISTS reports_status ON reports (status);

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

INSERT OR IGNORE INTO meta (key, value) VALUES ('blocklist_version', 0);

-- Private examples for pattern evaluation. No social account or post IDs.
CREATE TABLE IF NOT EXISTS pattern_feedback (
  id TEXT PRIMARY KEY,
  contributor TEXT NOT NULL,
  example TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','slop','useful','dismissed')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS feedback_status ON pattern_feedback(status, created_at);
CREATE INDEX IF NOT EXISTS feedback_contributor ON pattern_feedback(contributor, created_at);
CREATE INDEX IF NOT EXISTS feedback_age ON pattern_feedback(created_at);
