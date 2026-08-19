import type Database from "better-sqlite3";

/**
 * Idempotent schema setup, run once by db/client.ts immediately after
 * opening the connection — before any other module's top-level
 * db.prepare() calls can execute against tables that don't exist yet.
 */
export function ensureSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS listings (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      source        TEXT NOT NULL,
      source_id     TEXT,
      title         TEXT NOT NULL,
      company       TEXT NOT NULL,
      location      TEXT,
      url           TEXT NOT NULL,
      posted_date   TEXT,
      flagged       INTEGER NOT NULL DEFAULT 0,
      flag_reason   TEXT,
      raw_json      TEXT,
      first_seen_at TEXT NOT NULL,
      last_seen_at  TEXT NOT NULL,
      UNIQUE(source, url)
    );

    CREATE INDEX IF NOT EXISTS idx_listings_source ON listings(source);

    -- source_health: consecutive-failure/empty tracking that flips a status
    -- flag when a source crosses the configured threshold. In production this
    -- flip would trigger an alert (page/Slack); here it's a log line, see
    -- src/db/sourceHealth.ts.
    CREATE TABLE IF NOT EXISTS source_health (
      source                 TEXT PRIMARY KEY,
      status                 TEXT NOT NULL DEFAULT 'unknown',
      consecutive_failures   INTEGER NOT NULL DEFAULT 0,
      consecutive_empty      INTEGER NOT NULL DEFAULT 0,
      last_run_at            TEXT,
      last_success_at        TEXT,
      last_failure_at        TEXT,
      last_error             TEXT,
      last_records_ingested  INTEGER NOT NULL DEFAULT 0
    );

    -- source_shape: last-known field signature per source, used by the
    -- markup/shape diff check (src/ingestion/shapeDiff.ts) to detect
    -- unannounced upstream response changes.
    CREATE TABLE IF NOT EXISTS source_shape (
      source           TEXT PRIMARY KEY,
      field_signature   TEXT NOT NULL,
      signature_hash    TEXT NOT NULL,
      updated_at        TEXT NOT NULL
    );

    -- rate_budget: control-plane request budget, one row per (source, hour).
    -- Checked and incremented by src/control/rateBudget.ts before every
    -- outbound fetch attempt.
    CREATE TABLE IF NOT EXISTS rate_budget (
      source         TEXT NOT NULL,
      hour_bucket    TEXT NOT NULL,
      request_count  INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (source, hour_bucket)
    );
  `);
}
