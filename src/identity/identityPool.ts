import { randomUUID } from "node:crypto";
import { HEADER_BUNDLES } from "./headerBundles";
import { CONFIG } from "../config";
import { log, sleep } from "../util/log";

export interface Identity {
  id: string;
  bundleName: string;
  headers: Record<string, string>;
  requestCount: number;
  maxRequests: number;
  cooldownUntil: number | null;
  /**
   * Extension point: a per-identity proxy URL. Left undefined in this demo —
   * the safe public sources we target don't need IP rotation, and faking
   * rotation against a source that doesn't require it would just be theater.
   * src/ingestion/fetcher.ts already checks this field and, if set, routes
   * the request through an undici ProxyAgent, so wiring in a real proxy pool
   * later is a config change, not a rewrite. See DESIGN.md.
   */
  proxyUrl?: string;
}

function createIdentity(bundleIndex: number): Identity {
  const bundle = HEADER_BUNDLES[bundleIndex];
  return {
    id: randomUUID(),
    bundleName: bundle.name,
    headers: { ...bundle.headers },
    requestCount: 0,
    maxRequests: CONFIG.identity.maxRequestsPerIdentity,
    cooldownUntil: null,
    proxyUrl: undefined,
  };
}

class IdentityPool {
  private identities: Identity[];

  constructor() {
    this.identities = HEADER_BUNDLES.map((_, i) => createIdentity(i));
  }

  /**
   * Returns the least-used identity that isn't cooling down. If every
   * identity is currently retired, waits for the soonest one to become
   * available rather than reusing a retired identity early — a cooldown
   * that can be skipped isn't a real cooldown.
   */
  async acquire(): Promise<Identity> {
    for (;;) {
      const now = Date.now();
      for (const identity of this.identities) {
        if (identity.cooldownUntil !== null && identity.cooldownUntil <= now) {
          identity.requestCount = 0;
          identity.cooldownUntil = null;
        }
      }

      const available = this.identities.filter((i) => i.cooldownUntil === null);
      if (available.length > 0) {
        available.sort((a, b) => a.requestCount - b.requestCount);
        return available[0];
      }

      const soonest = Math.min(...this.identities.map((i) => i.cooldownUntil ?? Infinity));
      const waitMs = Math.min(Math.max(50, soonest - now), 2000);
      log(`[identity] all ${this.identities.length} identities cooling down; waiting ${waitMs}ms`);
      await sleep(waitMs);
    }
  }

  /** Call after every request made with this identity, success or failure. */
  recordRequest(identity: Identity): void {
    identity.requestCount += 1;
    if (identity.requestCount >= identity.maxRequests) {
      identity.cooldownUntil = Date.now() + CONFIG.identity.cooldownMs;
      log(
        `[identity] ${identity.bundleName} (${identity.id.slice(0, 8)}) retired after ${identity.requestCount} requests; ` +
          `cooling down for ${CONFIG.identity.cooldownMs}ms`
      );
    }
  }

  snapshot() {
    return this.identities.map((i) => ({
      id: i.id,
      bundle: i.bundleName,
      requestCount: i.requestCount,
      maxRequests: i.maxRequests,
      cooldownUntil: i.cooldownUntil ? new Date(i.cooldownUntil).toISOString() : null,
      hasProxy: Boolean(i.proxyUrl),
    }));
  }
}

export const identityPool = new IdentityPool();
