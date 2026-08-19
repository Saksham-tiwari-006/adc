import { SourceDefinition } from "./types";
import { CanonicalCandidate } from "../schema";

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

/**
 * RemoteOK's public JSON API (https://remoteok.com/api). The response is a
 * bare array whose first element is a legal/attribution notice, not a job —
 * it has no `id` field, which is what we filter on.
 *
 * Field mapping: RemoteOK calls the job title "position", not "title".
 */
export const remoteOkSource: SourceDefinition = {
  name: "remoteok",
  url: "https://remoteok.com/api",

  parse(rawBody: string): CanonicalCandidate[] {
    const data = JSON.parse(rawBody);
    if (!Array.isArray(data)) {
      throw new Error("expected top-level array from RemoteOK API");
    }

    return data
      .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object" && "id" in entry)
      .map((entry): CanonicalCandidate => ({
        source: "remoteok",
        sourceId: str(entry.id),
        title: str(entry.position),
        company: str(entry.company),
        location: str(entry.location),
        url: str(entry.url) ?? str(entry.apply_url),
        postedDate: str(entry.date),
        raw: entry,
      }));
  },
};
