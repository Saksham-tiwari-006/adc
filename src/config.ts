import path from "node:path";

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const CONFIG = {
  port: envInt("PORT", 3000),
  dbPath: process.env.DB_PATH || path.join(__dirname, "..", "data", "pipeline.db"),
  scheduleCron: process.env.SCHEDULE_CRON || "*/15 * * * *",

  // Control plane: requests per source allowed in a rolling one-hour bucket.
  // Checked by src/control/rateBudget.ts before every fetch attempt, including retries.
  rateBudget: {
    maxRequestsPerHour: envInt("MAX_REQUESTS_PER_HOUR", 20),
  },

  // Identity layer: how many requests an identity may make before it must
  // retire and cool down before reuse.
  identity: {
    maxRequestsPerIdentity: envInt("IDENTITY_MAX_REQUESTS", 8),
    cooldownMs: envInt("IDENTITY_COOLDOWN_MS", 5 * 60 * 1000),
  },

  // Ingestion/resilience: jitter window between requests, retry backoff
  // schedule (ms), and per-request timeout.
  //
  // The 1000ms floor is not arbitrary: RemoteOK's robots.txt publishes
  // `Crawl-delay: 1` for User-agent: *. This project follows it as a floor
  // rather than a target, even though nothing here technically enforces it
  // upstream. See DESIGN.md, "Where we stop".
  fetch: {
    minJitterMs: envInt("FETCH_MIN_JITTER_MS", 1000),
    maxJitterMs: envInt("FETCH_MAX_JITTER_MS", 2500),
    retryDelaysMs: [1000, 2000, 4000],
    timeoutMs: envInt("FETCH_TIMEOUT_MS", 10_000),
  },

  // Storage + observability: consecutive failures/empty responses before a
  // source flips from healthy to degraded.
  health: {
    consecutiveThreshold: envInt("HEALTH_CONSECUTIVE_THRESHOLD", 3),
  },
};
