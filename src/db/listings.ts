import { db } from "./client";

export interface ListingRow {
  source: string;
  sourceId?: string;
  title: string;
  company: string;
  location: string;
  url: string;
  postedDate: string;
  flagged: boolean;
  flagReason?: string;
  raw: unknown;
}

const RAW_JSON_MAX_CHARS = 20_000;

const upsertStmt = db.prepare(`
  INSERT INTO listings
    (source, source_id, title, company, location, url, posted_date, flagged, flag_reason, raw_json, first_seen_at, last_seen_at)
  VALUES
    (@source, @sourceId, @title, @company, @location, @url, @postedDate, @flagged, @flagReason, @rawJson, @now, @now)
  ON CONFLICT(source, url) DO UPDATE SET
    title         = excluded.title,
    company       = excluded.company,
    location      = excluded.location,
    posted_date   = excluded.posted_date,
    flagged       = excluded.flagged,
    flag_reason   = excluded.flag_reason,
    raw_json      = excluded.raw_json,
    last_seen_at  = excluded.last_seen_at
`);

/** Insert a new listing, or refresh an existing one deduplicated on (source, url). */
export function upsertListing(row: ListingRow): void {
  upsertStmt.run({
    source: row.source,
    sourceId: row.sourceId ?? null,
    title: row.title,
    company: row.company,
    location: row.location,
    url: row.url,
    postedDate: row.postedDate,
    flagged: row.flagged ? 1 : 0,
    flagReason: row.flagReason ?? null,
    rawJson: JSON.stringify(row.raw).slice(0, RAW_JSON_MAX_CHARS),
    now: new Date().toISOString(),
  });
}

export function countListings(): number {
  return (db.prepare("SELECT COUNT(*) AS c FROM listings").get() as { c: number }).c;
}

export function countFlagged(): number {
  return (db.prepare("SELECT COUNT(*) AS c FROM listings WHERE flagged = 1").get() as { c: number }).c;
}

export function recentListings(limit = 50) {
  return db
    .prepare(
      `SELECT source, title, company, location, url, posted_date, flagged, flag_reason, last_seen_at
       FROM listings ORDER BY last_seen_at DESC LIMIT ?`
    )
    .all(limit);
}
