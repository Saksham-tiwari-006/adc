import { db } from "../db/client";
import { CONFIG } from "../config";

export interface BudgetCheck {
  allowed: boolean;
  used: number;
  limit: number;
}

function hourBucket(now = new Date()): string {
  // e.g. "2026-08-19T14" — one bucket per source per hour.
  return now.toISOString().slice(0, 13);
}

/**
 * Control-plane gate: every outbound fetch attempt (including retries) must
 * call this first. Returns { allowed: false } once the source has used its
 * hourly budget, and the caller must not fire the request.
 */
export function checkAndConsumeBudget(source: string): BudgetCheck {
  const bucket = hourBucket();
  const limit = CONFIG.rateBudget.maxRequestsPerHour;

  const row = db
    .prepare("SELECT request_count FROM rate_budget WHERE source = ? AND hour_bucket = ?")
    .get(source, bucket) as { request_count: number } | undefined;
  const used = row?.request_count ?? 0;

  if (used >= limit) {
    return { allowed: false, used, limit };
  }

  db.prepare(
    `INSERT INTO rate_budget (source, hour_bucket, request_count) VALUES (?, ?, 1)
     ON CONFLICT(source, hour_bucket) DO UPDATE SET request_count = request_count + 1`
  ).run(source, bucket);

  return { allowed: true, used: used + 1, limit };
}

export function budgetSnapshot(source: string): BudgetCheck {
  const bucket = hourBucket();
  const limit = CONFIG.rateBudget.maxRequestsPerHour;
  const row = db
    .prepare("SELECT request_count FROM rate_budget WHERE source = ? AND hour_bucket = ?")
    .get(source, bucket) as { request_count: number } | undefined;
  const used = row?.request_count ?? 0;
  return { allowed: used < limit, used, limit };
}
