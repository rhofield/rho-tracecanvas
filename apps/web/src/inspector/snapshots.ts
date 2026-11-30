import type { SnapshotRecord, ValueSnapshot } from "@rho-tracecanvas/contracts";
import { useQuery } from "@tanstack/react-query";
import { validateTraceLine as validate } from "../api/traceSchema";

/** Where captured values come from: an imported trace now, the server later. */
export interface SnapshotSource {
  /** Identifies the source in query keys so values from different recordings never mix. */
  readonly key: string;
  has(id: string): boolean;
  load(id: string): Promise<ValueSnapshot>;
}

// Trace writers emit `{"kind":"snapshot","snapshot":{"id":...` first, which lets
// the importer index a snapshot line without parsing its (possibly large) value.
const SNAPSHOT_PREFIX = /^\s*\{"kind":"snapshot","snapshot":\{"id":("(?:[^"\\]|\\.)*")/;

/** The snapshot id of a JSONL line, when it can be read without parsing the line. */
export function snapshotLineId(raw: string): string | undefined {
  const match = SNAPSHOT_PREFIX.exec(raw);
  return match ? (JSON.parse(match[1]) as string) : undefined;
}

/**
 * Snapshots of an imported recording, kept as raw JSONL until first requested.
 * Each one is parsed and schema-validated on demand, then cached.
 */
export class TraceSnapshotSource implements SnapshotSource {
  private readonly raw = new Map<string, { line: number; text: string }>();
  private readonly parsed = new Map<string, ValueSnapshot>();

  constructor(readonly key: string) {}

  /** Index a raw snapshot line (1-based `line` for error messages). */
  addRaw(id: string, line: number, text: string) {
    this.raw.set(id, { line, text });
    this.parsed.delete(id);
  }

  /** Register a snapshot that was already parsed and validated. */
  addParsed(record: SnapshotRecord) {
    this.parsed.set(record.snapshot.id, record.snapshot);
    this.raw.delete(record.snapshot.id);
  }

  get size() { return this.raw.size + this.parsed.size; }

  has(id: string) { return this.parsed.has(id) || this.raw.has(id); }

  /** Synchronous lookup; throws when the snapshot is missing or invalid. */
  get(id: string): ValueSnapshot {
    const cached = this.parsed.get(id);
    if (cached) return cached;
    const entry = this.raw.get(id);
    if (!entry) throw new Error(`Snapshot ${id} was not recorded.`);
    let value: unknown;
    try { value = JSON.parse(entry.text); }
    catch { throw new Error(`Line ${entry.line}: invalid JSON.`); }
    if (!validate(value) || value.kind !== "snapshot" || value.snapshot.id !== id) {
      throw new Error(`Line ${entry.line}: invalid snapshot record (${validate.errors?.[0]?.message ?? "id mismatch"}).`);
    }
    this.raw.delete(id);
    this.parsed.set(id, value.snapshot);
    return value.snapshot;
  }

  async load(id: string) { return this.get(id); }
}

/** Load one snapshot on demand; `id` undefined means nothing was captured. */
export function useSnapshot(source: SnapshotSource | undefined, id: string | undefined) {
  return useQuery({
    queryKey: ["snapshot", source?.key, id],
    queryFn: () => source!.load(id!),
    enabled: Boolean(source && id),
    staleTime: Infinity,
    retry: false,
  });
}
