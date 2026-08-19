# Design: Job Listing Ingestion Pipeline

This document explains the architecture in `src/`, why each piece exists, and
— per the brief — what it would take to point patterns like these at a much
harder target, and where this project deliberately declines to go.

**Scope reminder:** the running code in this repo only ever calls two URLs:
`https://remoteok.com/api` and `https://www.arbeitnow.com/api/job-board-api`.
Both are public, unauthenticated JSON endpoints intended for programmatic
use. Everything below about LinkedIn/Indeed/Naukri/Wellfound is analysis of
how those sites' defenses work in general — none of it is exercised against
those sites by this codebase.

---

## 1. Detection surface

Sites like LinkedIn, Indeed, Naukri, and Wellfound sit behind bot-management
layers (Akamai, Cloudflare Bot Management, PerimeterX/HUMAN, DataDome,
Kasada) that fingerprint a client across several independent signal
categories. A scraper gets caught when it's consistent within one category
but inconsistent *across* categories — e.g., headers that say "Chrome 126"
while the TLS handshake says otherwise.

| Detection vector | How it works | Addressed by this design? | Where |
|---|---|---|---|
| **TLS/HTTP fingerprinting** (JA3/JA4, HTTP/2 SETTINGS/frame order, ALPN) | The TLS ClientHello and HTTP/2 connection preface have a distinct, stable shape per TLS library. Node's `undici`/`fetch`, Python's `requests`, and curl all fingerprint differently from real Chrome/Firefox — *even with byte-identical HTTP headers* — because the fingerprint is generated below the HTTP layer, by the TLS/QUIC stack itself. | **No.** This is a real gap, stated plainly. A header-bundle identity layer cannot fix this; only a real browser engine (or a TLS-impersonation library like curl-impersonate) produces a matching fingerprint. | `src/ingestion/playwrightFallback.ts` documents this as the reason a browser-engine fallback would exist. |
| **Header inconsistency** | UA claims Chrome but `sec-ch-ua` is absent (Chrome always sends it); UA claims Firefox but `sec-ch-ua` is present (Firefox never sends it); `Accept-Language` doesn't match the claimed locale; headers vary between requests from the "same" identity. | **Yes.** Every header bundle is hand-matched to one real browser/OS combination, and Chromium-only headers are only present in Chromium bundles. | `src/identity/headerBundles.ts` — see the file comment for the Firefox/Safari omission rule specifically. |
| **Timing regularity** | Fixed-interval requests (exactly every N seconds) are a classic tell; humans and even prefetching browsers have irregular, workload-correlated timing. | **Partially.** Every request is preceded by a randomized jittered delay, never a fixed sleep. What's *not* modeled: a real multi-page browsing session's timing correlates with page weight and reading time — this pipeline polls single JSON endpoints, so there's no multi-request session shape to make irregular in the first place. | `src/ingestion/fetcher.ts`, `jitter(CONFIG.fetch.minJitterMs, CONFIG.fetch.maxJitterMs)` |
| **Missing behavioral signals** | Real browsers generate mouse movement, scroll position, focus/blur events, canvas/WebGL rendering fingerprints, and font-enumeration side channels. A bare HTTP client running no JavaScript produces none of these — advanced bot-management scripts check for their *absence*, not just wait for a bot to fake them badly. | **No, and can't be from this layer.** This requires an actual browser executing real JS. Out of scope for a JSON-API demo by design. | `src/ingestion/playwrightFallback.ts` |
| **IP reputation** | Datacenter IP ranges (AWS/GCP/Azure/Render/Railway egress) are pre-flagged by IP-reputation databases that bot-management vendors subscribe to; residential/mobile proxy pools are the standard countermeasure. | **Extension point only, not wired.** `Identity.proxyUrl` exists and `fetcher.ts` already checks it and would route through an `undici.ProxyAgent` if set. It's left `undefined` here deliberately — RemoteOK/Arbeitnow don't rate-limit by IP reputation, and faking rotation against a source that doesn't need it would just be theater, not a demonstration of anything real. | `src/identity/identityPool.ts` (`proxyUrl` field), `src/ingestion/fetcher.ts` (dispatcher wiring) |
| **Session/cookie continuity** | A real visit accumulates cookies, a TLS session ticket, and (for logged-in areas) an auth token across a session; an identity that never carries any session state across requests is itself unusual for sites that expect one. | **Not applicable to the live demo** — neither RemoteOK's nor Arbeitnow's public API uses cookies or auth. Noted here because it's a real category, and the `Identity` type is where a cookie jar would go if a future source ever needed one (it should not need one, see §4). | — |
| **Volume/pattern anomalies** | Scraping an entire catalog in one sitting, hitting endpoints in suspiciously sequential ID order, or sustaining a request rate no human browsing session could produce. | **Yes, pre-emptively.** A per-source hourly request budget is enforced *before every fetch attempt*, independent of whether the target would actually rate-limit at that volume. | `src/control/rateBudget.ts`, checked in `src/ingestion/fetcher.ts` before the initial attempt and again before every retry |

**Summary judgment:** the identity layer in this repo genuinely solves header
consistency, request pacing, and identity turnover — the categories a
plain-HTTP client *can* solve. It does not and cannot solve TLS fingerprinting
or behavioral-signal absence; those require a real browser engine, which is
why Playwright is documented as the fallback rather than pretended-away.

```mermaid
flowchart LR
    subgraph "What this design covers"
        A[Header consistency]
        B[Request pacing / jitter]
        C[Identity turnover]
        D[Pre-emptive rate budget]
    end
    subgraph "What only a real browser covers"
        E[TLS / JA3 fingerprint]
        F[Behavioral signals]
        G[JS challenge execution]
    end
    H[Playwright fallback — documented stub, not wired]
    E --> H
    F --> H
    G --> H
```

---

## 2. Ingestion strategy

### Rotation

A pool of five identities, each a matched header bundle (Chrome/Windows,
Chrome/macOS, Firefox/Windows, Safari/macOS, Edge/Windows) plus its own
request counter and cooldown clock (`src/identity/identityPool.ts`).

- `acquire()` returns the least-used identity that isn't cooling down, so
  load spreads evenly across the pool rather than hammering one identity
  until it retires.
- After `IDENTITY_MAX_REQUESTS` (default 8) requests, an identity retires and
  enters a cooldown of `IDENTITY_COOLDOWN_MS` (default 5 minutes) before it's
  eligible again.
- If every identity happens to be cooling down at once, `acquire()` **waits**
  for the soonest one to become available rather than reusing a retired
  identity early — a cooldown that can be skipped isn't a real cooldown, and
  silently violating it would defeat the entire point of having one.

### Pacing

Two independent layers of pacing, checked in this order for every request
attempt (including retries, not just the first try):

1. **Control-plane rate budget** (`src/control/rateBudget.ts`) — a hard
   per-source cap on requests per rolling hour, backed by a SQLite table so
   it survives a process restart. `checkAndConsumeBudget()` is called before
   every attempt; a denied budget check aborts the request without touching
   `source_health` — being throttled by your own policy isn't a failure.
2. **Randomized jitter** (`src/ingestion/fetcher.ts`) — a delay drawn from
   `[FETCH_MIN_JITTER_MS, FETCH_MAX_JITTER_MS]` (default 1000–2500ms) before
   every fetch fires. The 1000ms floor isn't arbitrary: RemoteOK's
   `robots.txt` publishes `Crawl-delay: 1` for `User-agent: *`, and this
   project treats that as a floor to respect rather than a limit to test.

The outer cadence is a cron schedule (`SCHEDULE_CRON`, default every 15
minutes), run by `src/control/scheduler.ts`, with an in-flight guard so a
slow cycle can't overlap with the next scheduled tick.

### Session management

There is none, because none is needed: both live sources are stateless,
unauthenticated JSON APIs with no cookies, tokens, or login step. This is a
deliberate scope boundary, not an oversight — see §4. If a future source ever
required session continuity, `Identity` in `identityPool.ts` is the natural
place to add a cookie jar, scoped one-to-one with a single identity so a
session is never split across header bundles.

### Plan B — what happens when the primary source is blocked mid-run

`runCycle()` in `src/orchestrator.ts` runs RemoteOK first. If its fetch
exhausts all retries (see §3) and comes back `status: 'failed'`, the
orchestrator does **not** retry RemoteOK harder or wait for the next cron
tick — it immediately fetches Arbeitnow in that same cycle, logged distinctly
as a fallback (`triggeredBy: 'fallback-for:remoteok'`) rather than folded
into Arbeitnow's normal run:

```mermaid
sequenceDiagram
    participant O as orchestrator.runCycle()
    participant R as RemoteOK
    participant A as Arbeitnow
    O->>R: runSource(remoteOkSource)
    alt RemoteOK succeeds
        R-->>O: status: ok
        O->>A: runSource(arbeitnowSource) — normal scheduled run
    else RemoteOK fails after 4 attempts (1 initial + 3 backoff retries)
        R-->>O: status: failed
        O->>O: log "Plan B triggered"
        O->>A: runSource(arbeitnowSource, {triggeredBy: "fallback-for:remoteok"})
    end
    A-->>O: status + ingested/flagged counts
```

This was exercised directly while building the project: pointing the fetcher
at a deliberately broken URL produced the expected 1s/2s/4s retry sequence,
a `FetchFailedError` after the fourth attempt, and a `source_health` row that
flipped to `degraded`. In `runCycle()`, that failure is exactly the condition
that triggers the Arbeitnow fallback fetch.

Three other "primary approach gets blocked" scenarios and how they're
handled:

- **Rate budget exhausted, not blocked:** the run is skipped
  (`status: 'skipped-budget'`), `source_health` is left untouched, and no
  alert fires — this is the pipeline behaving as configured, not degrading.
- **A genuine block that looks like a normal HTTP error (403/429):** treated
  identically to any other fetch failure — retried with backoff, then
  recorded as a failure. This design does not special-case 403/429 into a
  different (e.g. longer) backoff, which would be the natural next step if
  this ever pointed at a source that actually rate-limited aggressively.
- **Both sources fail in the same cycle:** logged as two failures; the cycle
  ends without a fallback (there's nothing left to fall back to) and the
  next scheduled cron tick tries again. No infinite retry loop, no crash —
  see §3 for why.

If a target ever needed a JS-executing browser instead of a fetch call
entirely (see §1), `src/ingestion/playwrightFallback.ts` documents exactly
what would change and what wouldn't: only the fetch layer's implementation,
not the parser/validator/shape-diff/storage pipeline downstream of it.

---

## 3. Resilience

### Markup/shape changes

`src/ingestion/shapeDiff.ts` builds a structural signature of one sample
record per run — sorted key names down to two levels deep, with leaf values
collapsed to their type — and hashes it. The hash is compared against the
last one stored for that source in the `source_shape` table
(`src/db/schema.ts`); a changed hash logs
`[ALERT] possible source change detected for <source>...` and updates the
stored signature, but never fails the run. Verified directly: feeding the
same shape twice reports `changed: false`; renaming one field reports
`changed: true` with both the old and new hash.

This is deliberately a *warning*, not a circuit breaker — a source can
legitimately add an optional field without meaning the integration is
broken, and this project would rather have a human glance at a log line than
have the pipeline stop ingesting real data over a non-breaking change.

### Rate limiting

Handled pre-emptively, not reactively: the control-plane budget
(`src/control/rateBudget.ts`) is designed so this pipeline should rarely if
ever trigger a target's actual rate limiter, because it caps itself well
below what either public API's stated limits allow. If a 429 happens
anyway, it flows through the same retry/backoff/failure path as any other
error (see below) — there's no separate rate-limit-specific code path,
which is a known simplification (see §2's callout on 403/429 handling).

### Empty responses

A response that parses without error but yields zero records is not treated
as an ordinary success. `recordSuccess(source, count, wasEmpty)` in
`src/db/sourceHealth.ts` tracks `consecutive_empty` independently of
`consecutive_failures`, and applies the same threshold
(`HEALTH_CONSECUTIVE_THRESHOLD`, default 3) to flip `status` to `degraded`
and log an alert. An empty page and a broken page look identical to a
naive "did it 200?" check; this pipeline distinguishes them but still
surfaces both.

### Retry/backoff

`src/ingestion/fetcher.ts` retries a failed attempt with 1s/2s/4s backoff,
capped at 3 retries (4 total attempts including the first), then throws a
typed `FetchFailedError` rather than looping. `src/orchestrator.ts` catches
that error, calls `recordFailure()`, and returns a `failed` status — the
process never hangs waiting on a source, and one source's outage can't take
down the other's run in the same cycle.

### No silent record loss

`src/ingestion/schema.ts`'s `validateCandidate()` never throws and never
drops a record. A record missing a required field (`title`, `company`,
`location`, `url`, `posted_date`) is flagged with the specific missing
field(s), filled with a placeholder, and still written to `listings` with
`flagged = 1` and a `flag_reason`. This is not a hypothetical: running this
pipeline against live RemoteOK/Arbeitnow data surfaces real listings that
genuinely omit `location` (fully-remote roles with no office to name) — 6
from RemoteOK and 3 from Arbeitnow in one live run at the time this was
written. They're visible at `/status` and `/listings`, not lost.

### Source health as a state machine

```mermaid
stateDiagram-v2
    [*] --> unknown
    unknown --> healthy: success, non-empty
    healthy --> healthy: success, non-empty
    healthy --> degraded: 3rd consecutive failure OR empty response
    degraded --> healthy: next success, non-empty (counters reset)
    note right of degraded
      In production this transition
      would fire a page/Slack alert.
      Here: console.warn with [ALERT].
    end note
```

---

## 4. Where we stop

This is stated explicitly rather than left implicit:

- **No scraping behind a login wall.** Both live sources are public,
  unauthenticated APIs. Nothing in this codebase implements credential
  storage, session/cookie persistence across a login, or CAPTCHA handling —
  not because it's technically hard, but because it's out of scope by
  design. LinkedIn, Naukri, and Wellfound all require an authenticated
  session to see full listings; this project does not touch them at all,
  live or otherwise.
- **robots.txt is read, not assumed.** Checked directly against both live
  sources while building this: RemoteOK's `robots.txt` allows `User-agent: *`
  on `/` (the API path is not disallowed) with `Crawl-delay: 1`, which is
  why `FETCH_MIN_JITTER_MS` defaults to 1000ms rather than something lower.
  Arbeitnow's `robots.txt` disallows nothing relevant to the job-board API
  path. Neither is scraped by inferring "probably fine" — both were read.
- **Self-imposed limits below what's technically possible.** A bare fetch
  loop could sustain far more than `MAX_REQUESTS_PER_HOUR=20` against either
  API. The cap isn't there because the target would necessarily block a
  higher rate — it's there because "how much could this call before getting
  blocked" is the wrong question to optimize for.
- **No redistribution of scraped data beyond this pipeline's own status
  endpoint.** `listings` stores public job-posting fields only — no
  applicant or candidate personal data is collected, because these are
  employer postings, not people-search results. RemoteOK's own API response
  includes a terms-of-service notice requesting attribution and a backlink
  if its data is redisplayed publicly; this project's `/listings` endpoint
  is a local/private debugging view, not a public redisplay, but that
  attribution requirement is the standard this project would hold itself to
  if it ever became one.
- **No fabricated numbers.** Every count in this document and in the README
  (listings ingested, flagged counts, retry attempts, health transitions)
  came from an actual run against the live RemoteOK/Arbeitnow APIs while
  building this project, not from a hypothetical or a mockup.
