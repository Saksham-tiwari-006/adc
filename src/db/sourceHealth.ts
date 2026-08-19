import { db } from "./client";
import { CONFIG } from "../config";
import { warn } from "../util/log";

export type HealthStatus = "unknown" | "healthy" | "degraded";

export interface SourceHealthRow {
  source: string;
  status: HealthStatus;
  consecutive_failures: number;
  consecutive_empty: number;
  last_run_at: string | null;
  last_success_at: string | null;
  last_failure_at: string | null;
  last_error: string | null;
  last_records_ingested: number;
}

export function getHealth(source: string): SourceHealthRow | undefined {
  return db.prepare("SELECT * FROM source_health WHERE source = ?").get(source) as
    | SourceHealthRow
    | undefined;
}

export function listHealth(): SourceHealthRow[] {
  return db.prepare("SELECT * FROM source_health ORDER BY source").all() as SourceHealthRow[];
}

/** Ensures a row exists and stamps last_run_at. Call at the start of every source run. */
export function recordRunStart(source: string): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO source_health (source, status, last_run_at)
     VALUES (?, 'unknown', ?)
     ON CONFLICT(source) DO UPDATE SET last_run_at = excluded.last_run_at`
  ).run(source, now);
}

/**
 * Records a successful fetch+parse cycle. `wasEmpty` means the response
 * parsed cleanly but yielded zero records — tracked separately from hard
 * failures because an empty page is not necessarily broken, but repeated
 * empty pages from a normally-active source is a signal worth surfacing.
 */
export function recordSuccess(source: string, recordsIngested: number, wasEmpty: boolean): void {
  const now = new Date().toISOString();
  const current = getHealth(source);
  const consecutiveEmpty = wasEmpty ? (current?.consecutive_empty ?? 0) + 1 : 0;
  const status: HealthStatus =
    consecutiveEmpty >= CONFIG.health.consecutiveThreshold ? "degraded" : "healthy";

  if (status === "degraded" && consecutiveEmpty === CONFIG.health.consecutiveThreshold) {
    warn(
      `${source} returned empty/zero-record responses ${consecutiveEmpty} times in a row -> status=degraded ` +
        `(would trigger an on-call alert in production)`
    );
  }

  db.prepare(
    `UPDATE source_health SET
       status = ?, consecutive_failures = 0, consecutive_empty = ?,
       last_success_at = ?, last_error = NULL, last_records_ingested = ?
     WHERE source = ?`
  ).run(status, consecutiveEmpty, now, recordsIngested, source);
}

/** Records a hard failure (fetch/parse exhausted retries). */
export function recordFailure(source: string, errorMessage: string): void {
  const now = new Date().toISOString();
  const current = getHealth(source);
  const consecutiveFailures = (current?.consecutive_failures ?? 0) + 1;
  const status: HealthStatus =
    consecutiveFailures >= CONFIG.health.consecutiveThreshold
      ? "degraded"
      : (current?.status as HealthStatus | undefined) ?? "unknown";

  if (consecutiveFailures === CONFIG.health.consecutiveThreshold) {
    warn(
      `${source} has failed ${consecutiveFailures} times in a row -> status=degraded ` +
        `(would trigger an on-call alert in production)`
    );
  }

  db.prepare(
    `UPDATE source_health SET
       status = ?, consecutive_failures = ?, last_failure_at = ?, last_error = ?
     WHERE source = ?`
  ).run(status, consecutiveFailures, now, errorMessage, source);
}
