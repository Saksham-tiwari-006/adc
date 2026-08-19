import http from "node:http";
import { CONFIG } from "../config";
import { countListings, countFlagged, recentListings } from "../db/listings";
import { listHealth } from "../db/sourceHealth";
import { identityPool } from "../identity/identityPool";

function buildStatusPayload() {
  return {
    generatedAt: new Date().toISOString(),
    totals: { listings: countListings(), flagged: countFlagged() },
    sources: listHealth(),
    identities: identityPool.snapshot(),
  };
}

function sendJson(res: http.ServerResponse, statusCode: number, body: unknown): void {
  res.writeHead(statusCode, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body, null, 2));
}

/**
 * Minimal status/observability surface — no framework, just node:http.
 *   GET /status   -> per-source health, totals, identity pool snapshot
 *   GET /listings -> most recently seen listings
 *   GET /health   -> plain liveness check for the platform's health probe
 */
export function startStatusServer(): http.Server {
  const server = http.createServer((req, res) => {
    const url = req.url ?? "/";

    if (url === "/status") {
      sendJson(res, 200, buildStatusPayload());
      return;
    }
    if (url.startsWith("/listings")) {
      sendJson(res, 200, recentListings(50));
      return;
    }
    if (url === "/health") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("ok");
      return;
    }

    sendJson(res, 404, { error: "not found", tryInstead: ["/status", "/listings", "/health"] });
  });

  server.listen(CONFIG.port, () => {
    console.log(`[status] listening on :${CONFIG.port} (try /status, /listings, /health)`);
  });

  return server;
}
