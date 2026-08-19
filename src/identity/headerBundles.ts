/**
 * Matched header bundles.
 *
 * Every field in a bundle must be internally consistent, the way a real
 * browser's would be: User-Agent, Accept-Language, and the sec-ch-ua
 * client-hint trio all come from the same browser/OS combination and never
 * get mixed across bundles. Two details matter more than they look:
 *
 *  - Only Chromium-based browsers (Chrome, Edge) send sec-ch-ua* at all.
 *    Firefox and Safari never do — a bundle claiming to be Firefox but
 *    sending sec-ch-ua headers is exactly the kind of inconsistency this
 *    pool is designed to avoid (see DESIGN.md, "header inconsistency").
 *  - Accept-Language and timezone-shaped headers should stay fixed per
 *    identity for its lifetime, not vary request-to-request — a single
 *    session flip-flopping locales is itself a signal.
 */
export interface HeaderBundle {
  name: string;
  headers: Record<string, string>;
}

export const HEADER_BUNDLES: HeaderBundle[] = [
  {
    name: "chrome-windows",
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "en-US,en;q=0.9",
      "Accept-Encoding": "gzip, deflate, br",
      "sec-ch-ua": '"Chromium";v="126", "Not.A/Brand";v="24", "Google Chrome";v="126"',
      "sec-ch-ua-mobile": "?0",
      "sec-ch-ua-platform": '"Windows"',
      "Sec-Fetch-Site": "same-site",
      "Sec-Fetch-Mode": "cors",
      "Sec-Fetch-Dest": "empty",
      Connection: "keep-alive",
    },
  },
  {
    name: "chrome-macos",
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "en-US,en;q=0.9",
      "Accept-Encoding": "gzip, deflate, br",
      "sec-ch-ua": '"Chromium";v="126", "Not.A/Brand";v="24", "Google Chrome";v="126"',
      "sec-ch-ua-mobile": "?0",
      "sec-ch-ua-platform": '"macOS"',
      "Sec-Fetch-Site": "same-site",
      "Sec-Fetch-Mode": "cors",
      "Sec-Fetch-Dest": "empty",
      Connection: "keep-alive",
    },
  },
  {
    name: "firefox-windows",
    headers: {
      // Firefox does not send sec-ch-ua* client hints — intentionally absent.
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0",
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "en-US,en;q=0.5",
      "Accept-Encoding": "gzip, deflate, br",
      "Sec-Fetch-Site": "same-site",
      "Sec-Fetch-Mode": "cors",
      "Sec-Fetch-Dest": "empty",
      Connection: "keep-alive",
    },
  },
  {
    name: "safari-macos",
    headers: {
      // Safari also omits sec-ch-ua* client hints.
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "en-US,en;q=0.9",
      "Accept-Encoding": "gzip, deflate, br",
      Connection: "keep-alive",
    },
  },
  {
    name: "edge-windows",
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0",
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "en-US,en;q=0.9",
      "Accept-Encoding": "gzip, deflate, br",
      "sec-ch-ua": '"Chromium";v="126", "Not.A/Brand";v="24", "Microsoft Edge";v="126"',
      "sec-ch-ua-mobile": "?0",
      "sec-ch-ua-platform": '"Windows"',
      "Sec-Fetch-Site": "same-site",
      "Sec-Fetch-Mode": "cors",
      "Sec-Fetch-Dest": "empty",
      Connection: "keep-alive",
    },
  },
];
