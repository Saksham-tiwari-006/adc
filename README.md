# Job Listing Ingestion Pipeline

A portfolio/learning project: a deployable pipeline that pulls job listings
from public, scraping-friendly APIs on a schedule, and demonstrates the
architectural patterns used for resilient, low-detection-surface ingestion —
control plane, identity rotation, retry/backoff, and observability — without
ever touching a site that prohibits automated access.

**Live sources used (both public, documented, ToS-permitting):**
- [RemoteOK API](https://remoteok.com/api) — primary source
- [Arbeitnow API](https://www.arbeitnow.com/api/job-board-api) — secondary source, and automatic fallback ("Plan B") if RemoteOK's fetch fails outright

This project does **not** send any request to LinkedIn, Indeed, Naukri, or
Wellfound. See [DESIGN.md](./DESIGN.md) for how those sites' defenses work and
where this project draws the line.

## Quick start

```bash
npm install
cp .env.example .env      # optional — defaults work as-is
npm run run-once          # runs one full cycle against both sources, prints a summary
npm run status             # prints source health / totals / rate budget from SQLite
npm run dev                 # runs the scheduler + status HTTP server continuously
```

With `npm run dev` running, visit:
- `http://localhost:3000/status` — per-source health, totals, identity pool snapshot
- `http://localhost:3000/listings` — 50 most recently seen listings
- `http://localhost:3000/health` — plain liveness check

## Project layout (four layers)

```
src/
  config.ts                    # all tunables, env-driven

  control/                     # LAYER 1 — control plane
    scheduler.ts                # node-cron scheduling, overlap guard
    rateBudget.ts                # per-source hourly request budget (SQLite)

  identity/                    # LAYER 2 — identity layer
    headerBundles.ts             # matched UA/Accept-Language/sec-ch-ua sets
    identityPool.ts               # acquire/retire/cooldown, proxy extension point

  ingestion/                   # LAYER 3 — ingestion + resilience
    fetcher.ts                   # budget check -> identity -> jitter -> retry/backoff
    schema.ts                     # zod validation, flag-don't-drop
    shapeDiff.ts                   # field-signature hash, "possible source change" warning
    playwrightFallback.ts           # documented stub — see DESIGN.md
    sources/
      remoteok.ts                   # RemoteOK adapter
      arbeitnow.ts                   # Arbeitnow adapter

  db/                          # LAYER 4 — storage + observability
    client.ts                    # better-sqlite3 connection, runs schema on boot
    schema.ts                     # table definitions
    listings.ts                    # upsert, dedup on (source, url)
    sourceHealth.ts                 # consecutive-failure/empty tracking, status flips

  status/server.ts             # minimal HTTP status endpoint (no framework)
  orchestrator.ts              # ties all four layers together per source run

scripts/
  run-once.ts                  # CLI: run one cycle now, print a summary
  print-status.ts               # CLI: print health/totals/budget without an HTTP server
```

## Configuration

All tunables are environment variables (see `.env.example`):

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 3000 | status HTTP server port |
| `DB_PATH` | `./data/pipeline.db` | SQLite file location |
| `SCHEDULE_CRON` | `*/15 * * * *` | cron expression for the scheduler |
| `MAX_REQUESTS_PER_HOUR` | 20 | control-plane budget, per source |
| `IDENTITY_MAX_REQUESTS` | 8 | requests before an identity retires |
| `IDENTITY_COOLDOWN_MS` | 300000 | cooldown before a retired identity is reusable |
| `FETCH_MIN_JITTER_MS` / `FETCH_MAX_JITTER_MS` | 400 / 1800 | randomized pre-request delay window |
| `HEALTH_CONSECUTIVE_THRESHOLD` | 3 | consecutive failures/empty responses before a source flips to `degraded` |

## Deploying (Render or Railway)

The Dockerfile is single-stage: it installs full `devDependencies` (including
`typescript`) into the final image rather than doing a multi-stage prune.
This is a deliberate tradeoff — `better-sqlite3` is a native module, and
re-running `npm ci --omit=dev` in a separate final stage risks re-resolving
a different prebuilt binary than the one validated at build time. A slightly
larger image that's guaranteed to run is better than a slim one that might not.

**Render:**
1. Push this repo to GitHub.
2. In Render, "New +" → "Blueprint" → point at the repo — `render.yaml` is picked up automatically. Or "New +" → "Web Service" → Docker environment, and set the health check path to `/health`.
3. Free tier note: the filesystem is ephemeral and resets on every deploy/restart. `data/pipeline.db` will not survive a redeploy unless you attach a persistent disk (paid). That's fine for demonstrating the pipeline; it's not fine for long-term storage.

**Railway:**
1. Push this repo to GitHub.
2. In Railway, "New Project" → "Deploy from GitHub repo" — `railway.json` + the `Dockerfile` are picked up automatically.
3. Same ephemeral-filesystem caveat as Render applies to Railway's default volume-less deploys.

Neither of these steps was run against a live Render/Railway account as part
of building this project — the repo is deploy-ready and these are the exact
steps to finish it, but actually clicking "deploy" requires your account.

## What this project does *not* do

No fabricated metrics, uptime numbers, or user counts appear anywhere in this
README or in DESIGN.md. Every number you see running the pipeline (listings
ingested, flagged count, health status) comes from an actual live request to
RemoteOK or Arbeitnow at the time you ran it.
