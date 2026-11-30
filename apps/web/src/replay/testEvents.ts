import type { Invocation, TraceEvent, TraceLine } from "@rho-tracecanvas/contracts";
import { buildInvocationTree } from "../canvas/graph/invocationTree";

export type EventSpec = [type: TraceEvent["type"], invocationId: string];

/**
 * Build a tree from an ordered list of lifecycle events. An invocation's
 * parent is whichever invocation was active (called, not finished) when it was called.
 */
export function treeFromEvents(specs: EventSpec[], callSites: Record<string, string> = {}) {
  const lines: TraceLine[] = [];
  const stack: string[] = [];
  const parents = new Map<string, string | undefined>();
  const status = new Map<string, Invocation["status"]>();
  specs.forEach(([type, id], sequence) => {
    if (type === "call" && !parents.has(id)) parents.set(id, stack[stack.length - 1]);
    if (type === "call") stack.push(id);
    if (type === "return" || type === "unwind") {
      stack.splice(stack.lastIndexOf(id), 1);
      status.set(id, type === "return" ? "returned" : "raised");
    }
    lines.push({ kind: "event", event: {
      id: `ev${sequence}:${type}:${id}`, runId: "run", invocationId: id, parentInvocationId: parents.get(id),
      symbolId: `sym:${fn(id)}`, sequence, timestampNs: String(1000 + sequence), type,
    } });
  });
  for (const [id, parent] of parents) {
    lines.push({ kind: "invocation", invocation: {
      id, runId: "run", symbolId: `sym:${fn(id)}`, parentInvocationId: parent, callSiteId: callSites[id],
      startTimeNs: "0", status: status.get(id) ?? "running", threadId: "main",
    } });
  }
  return buildInvocationTree(lines);
}

/** Invocation ids look like `fn` or `fn#2`; the symbol is the part before `#`. */
const fn = (id: string) => id.split("#")[0];
