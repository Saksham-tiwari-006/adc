import { fetch, ProxyAgent } from "undici";
import { CONFIG } from "../config";
import { checkAndConsumeBudget } from "../control/rateBudget";
import { identityPool, Identity } from "../identity/identityPool";
import { log, sleep, jitter } from "../util/log";

export class BudgetExceededError extends Error {}
export class FetchFailedError extends Error {}

export interface FetchResult {
  raw: string;
  identity: Identity;
}

/**
 * Fetches a source URL with the full resilience stack:
 *  1. control-plane budget check before every attempt (initial + retries)
 *  2. an identity pulled from the pool, providing a matched header bundle
 *  3. a randomized jittered delay before firing (never a fixed sleep)
 *  4. retry with exponential backoff (1s/2s/4s), capped at 3 retries
 *
 * Throws BudgetExceededError if the source is out of budget, or
 * FetchFailedError once all attempts are exhausted. Callers are expected to
 * translate the latter into a source_health failure record and move on —
 * never loop forever.
 */
export async function fetchSourceJson(sourceName: string, url: string): Promise<FetchResult> {
  const budget = checkAndConsumeBudget(sourceName);
  if (!budget.allowed) {
    throw new BudgetExceededError(
      `rate budget exceeded for ${sourceName}: ${budget.used}/${budget.limit} requests this hour`
    );
  }

  const identity = await identityPool.acquire();

  const delayMs = jitter(CONFIG.fetch.minJitterMs, CONFIG.fetch.maxJitterMs);
  await sleep(delayMs);

  const retryDelays = CONFIG.fetch.retryDelaysMs;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    try {
      // Extension point: if this identity carries a proxyUrl, route through
      // it. Unset in this demo (see identity/identityPool.ts) — no source we
      // target needs IP rotation, so we don't fake it.
      const dispatcher = identity.proxyUrl ? new ProxyAgent(identity.proxyUrl) : undefined;

      const res = await fetch(url, {
        headers: identity.headers,
        dispatcher,
        signal: AbortSignal.timeout(CONFIG.fetch.timeoutMs),
      });
      identityPool.recordRequest(identity);

      if (!res.ok) {
        throw new FetchFailedError(`HTTP ${res.status} ${res.statusText} from ${sourceName}`);
      }

      const raw = await res.text();
      return { raw, identity };
    } catch (err) {
      lastError = err;
      const isLastAttempt = attempt === retryDelays.length;
      if (isLastAttempt) break;

      const backoff = retryDelays[attempt];
      log(
        `[fetcher] ${sourceName} attempt ${attempt + 1}/${retryDelays.length + 1} failed ` +
          `(${(err as Error).message}); retrying in ${backoff}ms`
      );
      await sleep(backoff);

      const retryBudget = checkAndConsumeBudget(sourceName);
      if (!retryBudget.allowed) {
        throw new BudgetExceededError(`rate budget exceeded mid-retry for ${sourceName}`);
      }
    }
  }

  throw new FetchFailedError(
    `all ${retryDelays.length + 1} attempts failed for ${sourceName}: ${(lastError as Error)?.message}`
  );
}
