import { createHash } from "node:crypto";
import { db } from "../db/client";

/**
 * Builds a stable structural signature of a value: sorted key names at each
 * level, down to `depth`, with leaf values collapsed to their type. Two
 * responses with the same signature have the same shape even if the actual
 * data differs; a changed signature means the source's response structure
 * itself changed (field renamed/added/removed) — not just its content.
 */
function fieldSignature(value: unknown, depth: number): unknown {
  if (depth <= 0 || value === null || typeof value !== "object") {
    return typeof value;
  }
  if (Array.isArray(value)) {
    return value.length > 0 ? [fieldSignature(value[0], depth - 1)] : [];
  }
  const keys = Object.keys(value as Record<string, unknown>).sort();
  const shape: Record<string, unknown> = {};
  for (const key of keys) {
    shape[key] = fieldSignature((value as Record<string, unknown>)[key], depth - 1);
  }
  return shape;
}

export interface ShapeCheckResult {
  changed: boolean;
  isFirstObservation: boolean;
  previousHash?: string;
  newHash: string;
}

/**
 * Compares a sample record's field signature against the last one stored for
 * this source, updating the stored signature either way. Never throws and
 * never fails a run — a shape change is a warning for a human to look at,
 * not a reason to stop ingesting.
 */
export function checkShape(source: string, sampleRecord: unknown): ShapeCheckResult {
  const signature = JSON.stringify(fieldSignature(sampleRecord, 2));
  const hash = createHash("sha256").update(signature).digest("hex");

  const row = db.prepare("SELECT signature_hash FROM source_shape WHERE source = ?").get(source) as
    | { signature_hash: string }
    | undefined;

  db.prepare(
    `INSERT INTO source_shape (source, field_signature, signature_hash, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(source) DO UPDATE SET
       field_signature = excluded.field_signature,
       signature_hash  = excluded.signature_hash,
       updated_at      = excluded.updated_at`
  ).run(source, signature, hash, new Date().toISOString());

  if (!row) {
    return { changed: false, isFirstObservation: true, newHash: hash };
  }
  return { changed: row.signature_hash !== hash, isFirstObservation: false, previousHash: row.signature_hash, newHash: hash };
}
