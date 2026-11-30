/* Generated from schemas/trace.v1.schema.json by scripts/generate-ts.mjs. Do not edit. */

/**
 * One line of a TraceCanvas JSONL trace file, schema version 1.1.0. The first line is a TraceHeader; the rest are records tagged by kind.
 */
export type TraceLine = TraceHeader | SymbolRecord | InvocationRecord | EventRecord | SnapshotRecord | SourceRecord;

export interface TraceHeader {
  kind: "header";
  run: ExecutionRun;
  schemaVersion: string;
}
/**
 * One recorded test execution.
 */
export interface ExecutionRun {
  endTimeNs?: string;
  id: string;
  metadata?: {
    [k: string]: unknown | undefined;
  };
  pythonVersion?: string;
  startTimeNs: string;
  status: "recording" | "passed" | "failed" | "error" | "incomplete";
  testId: string;
  workspaceId: string;
}
export interface SymbolRecord {
  kind: "symbol";
  symbol: Symbol;
}
/**
 * A function, method, class or module definition.
 */
export interface Symbol {
  docstring?: string;
  endLine: number;
  filePath: string;
  id: string;
  kind: "function" | "method" | "class" | "module";
  language: string;
  name: string;
  parentSymbolId?: string;
  qualifiedName: string;
  revisionId: string;
  signature?: string;
  startLine: number;
}
export interface InvocationRecord {
  invocation: Invocation;
  kind: "invocation";
}
/**
 * One execution of a function.
 */
export interface Invocation {
  callSiteId?: string;
  endTimeNs?: string;
  exceptionSnapshotId?: string;
  id: string;
  inputSnapshotId?: string;
  outputSnapshotId?: string;
  parentInvocationId?: string;
  runId: string;
  startTimeNs: string;
  status: "running" | "returned" | "raised" | "incomplete";
  symbolId: string;
  taskId?: string;
  threadId: string;
}
export interface EventRecord {
  event: TraceEvent;
  kind: "event";
}
/**
 * An individual event in an execution, ordered by ``sequence``.
 */
export interface TraceEvent {
  id: string;
  invocationId: string;
  line?: number;
  metadata?: {
    [k: string]: unknown | undefined;
  };
  parentInvocationId?: string;
  runId: string;
  sequence: number;
  snapshotId?: string;
  symbolId: string;
  timestampNs: string;
  type: "call" | "return" | "exception" | "unwind" | "branch" | "line" | "mutation" | "suspend" | "resume";
}
export interface SnapshotRecord {
  kind: "snapshot";
  snapshot: ValueSnapshot;
}
/**
 * An immutable capture of an argument, return value or exception.
 */
export interface ValueSnapshot {
  encoding: "json" | "summary" | "artifact";
  id: string;
  metadata?: {
    [k: string]: unknown | undefined;
  };
  redacted: boolean;
  representation: string;
  sizeBytes?: number;
  truncated: boolean;
  type: string;
  value?: unknown;
}
/**
 * The text of a recorded source file as it was when the run finished.
 *
 * Lets viewers show the code that ran even after the workspace changes.
 * ``content`` is omitted when the file was too large to embed.
 */
export interface SourceRecord {
  content?: string;
  kind: "source";
  path: string;
  sha256: string;
}

export const SCHEMA_VERSION = "1.1.0";
