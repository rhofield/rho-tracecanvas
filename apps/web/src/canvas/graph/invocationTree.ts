import type { Invocation, Symbol as CodeSymbol, TraceEvent, TraceLine } from "@rho-tracecanvas/contracts";

/** One invocation placed in the reconstructed call tree. */
export interface InvocationNode {
  invocation: Invocation;
  symbol?: CodeSymbol;
  parent?: InvocationNode;
  children: InvocationNode[];
  depth: number;
  /** Sequence of this invocation's `call` event, when one was recorded. */
  callSequence?: number;
  /** Id of this invocation's `call` event, when one was recorded. */
  callEventId?: string;
  /** Events recorded for this invocation, ordered by sequence. */
  events: TraceEvent[];
}

export interface InvocationTree {
  /** Top-level invocations (no parent, or parent missing from the trace), in execution order. */
  roots: InvocationNode[];
  byId: Map<string, InvocationNode>;
  symbols: Map<string, CodeSymbol>;
}

export interface TraceRecords {
  invocations: Invocation[];
  events?: TraceEvent[];
  symbols?: CodeSymbol[];
}

/** Split parsed JSONL trace lines into record lists. The header is ignored. */
export function collectRecords(lines: Iterable<TraceLine>): Required<TraceRecords> {
  const records: Required<TraceRecords> = { invocations: [], events: [], symbols: [] };
  for (const line of lines) {
    if (line.kind === "invocation") records.invocations.push(line.invocation);
    else if (line.kind === "event") records.events.push(line.event);
    else if (line.kind === "symbol") records.symbols.push(line.symbol);
  }
  return records;
}

/**
 * Reconstruct the invocation tree from recorded invocations and events.
 *
 * Children are ordered by the sequence of their `call` event, falling back to
 * start time, then id, so the result is deterministic for the same trace.
 * An invocation whose parent is absent from the trace becomes a root rather
 * than being dropped.
 */
export function buildInvocationTree(input: TraceRecords | Iterable<TraceLine>): InvocationTree {
  const records = isTraceRecords(input) ? input : collectRecords(input);
  const symbols = new Map((records.symbols ?? []).map((s) => [s.id, s]));
  const byId = new Map<string, InvocationNode>();

  for (const invocation of records.invocations) {
    byId.set(invocation.id, {
      invocation,
      symbol: symbols.get(invocation.symbolId),
      children: [],
      depth: 0,
      events: [],
    });
  }

  const events = [...(records.events ?? [])].sort((a, b) => a.sequence - b.sequence);
  for (const event of events) {
    const node = byId.get(event.invocationId);
    if (!node) continue;
    node.events.push(event);
    if (event.type === "call" && node.callSequence === undefined) {
      node.callSequence = event.sequence;
      node.callEventId = event.id;
    }
  }

  const roots: InvocationNode[] = [];
  for (const node of byId.values()) {
    const parentId = node.invocation.parentInvocationId;
    const parent = parentId !== undefined ? byId.get(parentId) : undefined;
    if (parent && !isAncestor(node, parent)) {
      node.parent = parent;
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }

  roots.sort(compareExecutionOrder);
  const stack = roots.map((node) => ({ node, depth: 0 }));
  while (stack.length > 0) {
    const { node, depth } = stack.pop()!;
    node.depth = depth;
    node.children.sort(compareExecutionOrder);
    for (const child of node.children) stack.push({ node: child, depth: depth + 1 });
  }

  return { roots, byId, symbols };
}

/** Path from a root to the given invocation, inclusive. Useful for breadcrumbs. */
export function pathToRoot(node: InvocationNode): InvocationNode[] {
  const path: InvocationNode[] = [];
  for (let current: InvocationNode | undefined = node; current; current = current.parent) {
    path.unshift(current);
  }
  return path;
}

export function compareExecutionOrder(a: InvocationNode, b: InvocationNode): number {
  if (a.callSequence !== undefined && b.callSequence !== undefined) {
    return a.callSequence - b.callSequence;
  }
  const aStart = BigInt(a.invocation.startTimeNs);
  const bStart = BigInt(b.invocation.startTimeNs);
  if (aStart !== bStart) return aStart < bStart ? -1 : 1;
  return a.invocation.id < b.invocation.id ? -1 : a.invocation.id > b.invocation.id ? 1 : 0;
}

/** Guards against parent cycles in malformed traces: true if `candidate` descends from `node`. */
function isAncestor(node: InvocationNode, candidate: InvocationNode): boolean {
  for (let current: InvocationNode | undefined = candidate; current; current = current.parent) {
    if (current === node) return true;
  }
  return false;
}

function isTraceRecords(input: TraceRecords | Iterable<TraceLine>): input is TraceRecords {
  return !(Symbol.iterator in input) && "invocations" in input;
}
