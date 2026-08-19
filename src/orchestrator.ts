import { fetchSourceJson, BudgetExceededError, FetchFailedError } from "./ingestion/fetcher";
import { validateCandidate } from "./ingestion/schema";
import { checkShape } from "./ingestion/shapeDiff";
import { upsertListing } from "./db/listings";
import { recordRunStart, recordSuccess, recordFailure } from "./db/sourceHealth";
import { SourceDefinition } from "./ingestion/sources/types";
import { remoteOkSource } from "./ingestion/sources/remoteok";
import { arbeitnowSource } from "./ingestion/sources/arbeitnow";
import { log, warn } from "./util/log";

export type RunStatus = "ok" | "failed" | "skipped-budget";

export interface RunResult {
  source: string;
  status: RunStatus;
  ingested: number;
  flagged: number;
  triggeredBy?: string;
}

/**
 * Runs one source end-to-end: budget-gated + identity-bearing fetch, retry
 * with backoff, parse, shape-diff check, per-record validation, storage, and
 * a source_health update. Never throws — failures are recorded and returned
 * as a status, so one bad source can't take down the cycle.
 */
async function runSource(source: SourceDefinition, opts: { triggeredBy?: string } = {}): Promise<RunResult> {
  recordRunStart(source.name);
  log(`[orchestrator] running source=${source.name}${opts.triggeredBy ? ` (triggered by: ${opts.triggeredBy})` : ""}`);

  let raw: string;
  try {
    const fetched = await fetchSourceJson(source.name, source.url);
    raw = fetched.raw;
  } catch (err) {
    if (err instanceof BudgetExceededError) {
      log(`[orchestrator] ${source.name} skipped: ${err.message}`);
      return { source: source.name, status: "skipped-budget", ingested: 0, flagged: 0, triggeredBy: opts.triggeredBy };
    }
    const message = err instanceof FetchFailedError ? err.message : (err as Error).message;
    recordFailure(source.name, message);
    log(`[orchestrator] ${source.name} FAILED after retries: ${message}`);
    return { source: source.name, status: "failed", ingested: 0, flagged: 0, triggeredBy: opts.triggeredBy };
  }

  let candidates;
  try {
    candidates = source.parse(raw);
  } catch (err) {
    const message = `parse error: ${(err as Error).message}`;
    recordFailure(source.name, message);
    log(`[orchestrator] ${source.name} parse FAILED: ${message}`);
    return { source: source.name, status: "failed", ingested: 0, flagged: 0, triggeredBy: opts.triggeredBy };
  }

  if (candidates.length > 0) {
    const shape = checkShape(source.name, candidates[0].raw);
    if (shape.changed) {
      warn(
        `possible source change detected for ${source.name}: response field signature changed ` +
          `(${shape.previousHash?.slice(0, 8)} -> ${shape.newHash.slice(0, 8)}). Field mapping in ` +
          `src/ingestion/sources/${source.name}.ts may be stale.`
      );
    }
  } else {
    log(`[orchestrator] ${source.name} returned 0 parsable records this run`);
  }

  let validCount = 0;
  let flaggedCount = 0;
  for (const candidate of candidates) {
    const result = validateCandidate(candidate);
    upsertListing({
      source: candidate.source,
      sourceId: candidate.sourceId,
      title: result.data.title,
      company: result.data.company,
      location: result.data.location,
      url: result.data.url,
      postedDate: result.data.posted_date,
      flagged: result.flagged,
      flagReason: result.flagged ? result.reason : undefined,
      raw: candidate.raw,
    });
    if (result.flagged) {
      flaggedCount++;
    } else {
      validCount++;
    }
  }

  const wasEmpty = candidates.length === 0;
  recordSuccess(source.name, validCount + flaggedCount, wasEmpty);
  log(`[orchestrator] ${source.name} OK: ${validCount} valid, ${flaggedCount} flagged`);
  return { source: source.name, status: "ok", ingested: validCount + flaggedCount, flagged: flaggedCount, triggeredBy: opts.triggeredBy };
}

/**
 * Runs one full cycle across all configured sources. RemoteOK is primary;
 * if its run fails outright (retries exhausted), Arbeitnow is fetched
 * immediately as Plan B instead of its normal scheduled run, so a blocked
 * primary source doesn't stall the pipeline's data flow for the cycle.
 */
export async function runCycle(): Promise<RunResult[]> {
  const results: RunResult[] = [];

  const remoteOkResult = await runSource(remoteOkSource);
  results.push(remoteOkResult);

  if (remoteOkResult.status === "failed") {
    log(`[orchestrator] Plan B triggered: ${remoteOkSource.name} failed this cycle -> immediate fallback fetch from ${arbeitnowSource.name}`);
    results.push(await runSource(arbeitnowSource, { triggeredBy: `fallback-for:${remoteOkSource.name}` }));
  } else {
    results.push(await runSource(arbeitnowSource));
  }

  return results;
}
