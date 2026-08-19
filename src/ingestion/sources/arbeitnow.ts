import { createHash } from "node:crypto";
import { SourceDefinition } from "./types";
import { CanonicalCandidate } from "../schema";

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function shortHash(input: string): string {
  return createHash("sha1").update(input).digest("hex").slice(0, 12);
}

/**
 * Arbeitnow's public job-board API (https://www.arbeitnow.com/api/job-board-api).
 * Listings live under the top-level `data` array; `created_at` is a Unix
 * timestamp in seconds rather than an ISO string, so it's converted here.
 *
 * This source doubles as the "Plan B" fallback target when RemoteOK's fetch
 * is exhausted mid-cycle — see runSourceWithFallback in src/orchestrator.ts.
 */
export const arbeitnowSource: SourceDefinition = {
  name: "arbeitnow",
  url: "https://www.arbeitnow.com/api/job-board-api",

  parse(rawBody: string): CanonicalCandidate[] {
    const parsed = JSON.parse(rawBody);
    const list = Array.isArray(parsed?.data) ? parsed.data : null;
    if (!list) {
      throw new Error("expected `data` array in Arbeitnow API response");
    }

    return list.map((entry: Record<string, unknown>): CanonicalCandidate => {
      const createdAt = typeof entry.created_at === "number" ? entry.created_at : undefined;
      return {
        source: "arbeitnow",
        sourceId: str(entry.slug) ?? shortHash(JSON.stringify(entry)),
        title: str(entry.title),
        company: str(entry.company_name),
        location: str(entry.location) ?? (entry.remote === true ? "Remote" : undefined),
        url: str(entry.url),
        postedDate: createdAt !== undefined ? new Date(createdAt * 1000).toISOString() : undefined,
        raw: entry,
      };
    });
  },
};
