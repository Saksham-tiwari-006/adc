/**
 * Documented fallback fetch path. NOT installed or wired up for this demo —
 * intentionally a stub. See DESIGN.md, "Ingestion strategy: Plan B".
 *
 * Why it isn't needed here: RemoteOK and Arbeitnow are plain JSON APIs; a
 * fetch() call with a realistic header bundle is all either one requires.
 * Nothing in this project's live demo justifies the cost of a real browser
 * engine.
 *
 * Why it would exist for a JS-rendered listing site with heavier defenses:
 * those sites check things fetch() cannot produce at all — TLS/JA3 fingerprint,
 * canvas/WebGL fingerprint, real input timing and mouse movement, a JS
 * execution environment to pass challenge scripts. Only a real browser
 * engine (Playwright/Puppeteer) generates those signals.
 *
 * If this were wired up: `playwright` would become a dependency, this
 * function would launch a persistent browser context per identity (reusing
 * the same UA/Accept-Language pairing as its header bundle, plus a matching
 * viewport/timezone), navigate with human-paced delays, and hand the
 * rendered DOM to the exact same parser -> validator -> shape-diff -> storage
 * pipeline the JSON path uses today. The fetch layer would change; the other
 * three layers would not.
 */
export interface BrowserFetchOptions {
  url: string;
  identityId: string;
}

export async function fetchWithBrowser(_options: BrowserFetchOptions): Promise<never> {
  throw new Error(
    "Playwright fallback is a documented stub for this portfolio demo and is not implemented. " +
      "See DESIGN.md (Ingestion strategy / Plan B) and the comment at the top of this file."
  );
}
