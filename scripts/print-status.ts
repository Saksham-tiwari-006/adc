import { db } from "../src/db/client";
import { listHealth } from "../src/db/sourceHealth";
import { countListings, countFlagged } from "../src/db/listings";

console.log("=== Source health ===");
console.table(
  listHealth().map((h) => ({
    source: h.source,
    status: h.status,
    consecutive_failures: h.consecutive_failures,
    consecutive_empty: h.consecutive_empty,
    last_run_at: h.last_run_at,
    last_success_at: h.last_success_at,
    last_records_ingested: h.last_records_ingested,
    last_error: h.last_error,
  }))
);

console.log("\n=== Totals ===");
console.log({ listings: countListings(), flagged: countFlagged() });

console.log("\n=== Rate budget (current hour) ===");
console.table(db.prepare("SELECT * FROM rate_budget ORDER BY hour_bucket DESC LIMIT 10").all());
