import { CanonicalCandidate } from "../schema";

export interface SourceDefinition {
  /** Stable identifier used as the DB key and in logs/health rows. */
  name: string;
  url: string;
  /** Parses a raw HTTP response body into canonical candidates. Never throws on individual bad records — only on a completely unparsable body. */
  parse(rawBody: string): CanonicalCandidate[];
}
