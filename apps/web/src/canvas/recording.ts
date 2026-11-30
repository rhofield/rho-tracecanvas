import type { SourceRecord, TraceLine } from "@rho-tracecanvas/contracts";
import { validateTraceLine as validate } from "../api/traceSchema";
import { buildInvocationTree } from "./graph/invocationTree";
import { snapshotLineId, TraceSnapshotSource } from "../inspector/snapshots";

let imports = 0;

/**
 * Validate every structural JSONL record before exposing it to graph
 * reconstruction. Snapshot lines are only indexed; their values are parsed
 * and validated when the inspector first asks for them.
 */
export function parseRecording(text: string) {
  const lines: TraceLine[] = [];
  const snapshots = new TraceSnapshotSource(`import-${++imports}`);
  // Source text the agent embedded, keyed by workspace-relative path.
  const sources = new Map<string, SourceRecord>();
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    if (!raw.trim()) continue;
    const snapshotId = lines.length > 0 ? snapshotLineId(raw) : undefined;
    if (snapshotId !== undefined) { snapshots.addRaw(snapshotId, index + 1, raw); continue; }
    let value: unknown;
    try { value = JSON.parse(raw); }
    catch { throw new Error(`Line ${index + 1}: invalid JSON.`); }
    if (!validate(value)) throw new Error(`Line ${index + 1}: invalid trace record (${validate.errors?.[0]?.message}).`);
    if (lines.length === 0 && value.kind !== "header") throw new Error("Recording must start with a trace header.");
    if (value.kind === "snapshot") snapshots.addParsed(value);
    else if (value.kind === "source") sources.set(value.path, value);
    else lines.push(value);
  }
  const header = lines[0];
  if (!header) throw new Error("Recording is empty.");
  if (header.kind !== "header") throw new Error("Recording must start with a trace header.");
  if (header.schemaVersion.split(".")[0] !== "1") throw new Error(`Unsupported trace version: ${header.schemaVersion}`);
  if (lines.slice(1).some(line => line.kind === "header")) throw new Error("Recording contains multiple headers.");
  for (const line of lines) {
    const runId = line.kind === "invocation" ? line.invocation.runId : line.kind === "event" ? line.event.runId : undefined;
    if (runId !== undefined && runId !== header.run.id) throw new Error("Recording contains records from a different run.");
  }
  return { run: header.run, tree: buildInvocationTree(lines), snapshots, sources };
}

export type Recording = ReturnType<typeof parseRecording>;
