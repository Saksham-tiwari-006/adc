import { z } from "zod";
import { createHash } from "node:crypto";

export const ListingSchema = z.object({
  title: z.string().min(1),
  company: z.string().min(1),
  location: z.string().min(1),
  url: z.string().url(),
  posted_date: z.string().min(1),
});

export type ValidatedListing = z.infer<typeof ListingSchema>;

/** Source-agnostic candidate produced by a source adapter's parse(). */
export interface CanonicalCandidate {
  source: string;
  sourceId?: string;
  title?: string;
  company?: string;
  location?: string;
  url?: string;
  postedDate?: string;
  raw: unknown;
}

export type ValidationResult =
  | { flagged: false; data: ValidatedListing }
  | { flagged: true; reason: string; data: ValidatedListing };

/**
 * Validates a candidate against the required-field schema. A record missing
 * required fields is never dropped or thrown away — it's flagged with the
 * reason, filled in with placeholders, and still stored so a human can see
 * what the source actually sent.
 */
export function validateCandidate(candidate: CanonicalCandidate): ValidationResult {
  const attempt = {
    title: candidate.title,
    company: candidate.company,
    location: candidate.location,
    url: candidate.url,
    posted_date: candidate.postedDate,
  };

  const result = ListingSchema.safeParse(attempt);
  if (result.success) {
    return { flagged: false, data: result.data };
  }

  const missingFields = result.error.issues.map((issue) => issue.path.join(".")).join(", ");
  const fallbackUrl =
    candidate.url && candidate.url.length > 0
      ? candidate.url
      : `flagged://${candidate.source}/${candidate.sourceId ?? shortHash(JSON.stringify(candidate.raw))}`;

  return {
    flagged: true,
    reason: `missing/invalid field(s): ${missingFields}`,
    data: {
      title: candidate.title && candidate.title.length > 0 ? candidate.title : "(missing title)",
      company: candidate.company && candidate.company.length > 0 ? candidate.company : "(missing company)",
      location: candidate.location && candidate.location.length > 0 ? candidate.location : "(missing location)",
      url: fallbackUrl,
      posted_date: candidate.postedDate && candidate.postedDate.length > 0 ? candidate.postedDate : "(missing date)",
    },
  };
}

function shortHash(input: string): string {
  return createHash("sha1").update(input).digest("hex").slice(0, 12);
}
