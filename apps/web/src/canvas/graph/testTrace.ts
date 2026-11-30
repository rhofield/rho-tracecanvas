import type { Invocation, Symbol as CodeSymbol, TraceEvent, TraceLine } from "@rho-tracecanvas/contracts";

export interface CallSpec {
  id: string;
  fn: string;
  parent?: string;
  callSite?: string;
  status?: Invocation["status"];
}

/**
 * Build trace lines for a list of calls given in execution (call) order.
 * Each call gets a `call` event; returns are emitted after all calls, which
 * is enough for tree and projection tests that only rely on call order.
 */
export function traceFromCalls(calls: CallSpec[]): TraceLine[] {
  const lines: TraceLine[] = [
    {
      kind: "header",
      schemaVersion: "1.0.0",
      run: { id: "run", testId: "t", workspaceId: "w", startTimeNs: "0", status: "passed" },
    },
  ];
  const fns = [...new Set(calls.map((c) => c.fn))];
  for (const fn of fns) {
    const symbol: CodeSymbol = {
      id: `sym:${fn}`,
      kind: "function",
      language: "python",
      name: fn,
      qualifiedName: `mod.${fn}`,
      filePath: "mod.py",
      startLine: 1,
      endLine: 2,
      revisionId: "rev",
    };
    lines.push({ kind: "symbol", symbol });
  }
  calls.forEach((c, i) => {
    const invocation: Invocation = {
      id: c.id,
      runId: "run",
      symbolId: `sym:${c.fn}`,
      parentInvocationId: c.parent,
      callSiteId: c.callSite,
      startTimeNs: String(1000 + i),
      status: c.status ?? "returned",
      threadId: "main",
    };
    const event: TraceEvent = {
      id: `ev:${c.id}:call`,
      runId: "run",
      invocationId: c.id,
      parentInvocationId: c.parent,
      symbolId: `sym:${c.fn}`,
      sequence: i * 2,
      timestampNs: String(1000 + i),
      type: "call",
    };
    lines.push({ kind: "invocation", invocation }, { kind: "event", event });
  });
  return lines;
}
