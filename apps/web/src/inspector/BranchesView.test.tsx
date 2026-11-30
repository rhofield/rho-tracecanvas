import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Symbol as CodeSymbol, TraceEvent } from "@rho-tracecanvas/contracts";
import { BranchesView } from "./BranchesView";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const recorded: CodeSymbol = {
  id: "py:m.py::classify", revisionId: "working-tree", language: "python", name: "classify",
  qualifiedName: "classify", kind: "function", filePath: "m.py", startLine: 1, endLine: 9,
};
const points = [{ id: "py:m.py::classify#L2", symbolId: recorded.id, kind: "if", line: 2,
  arms: [{ label: "if n < 0", startLine: 3, endLine: 3 }, { label: "else", startLine: 5, endLine: 6 }] }];
const returnedAt = (line: number) => [{ type: "return", line } as TraceEvent];

function show(staticSymbol: CodeSymbol, events: TraceEvent[]) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
    ok: true, status: 200, json: async () => url.includes("/symbols") ? { symbols: [staticSymbol], failures: [] } : points,
  })));
  render(<QueryClientProvider client={new QueryClient()}><BranchesView workspaceId="ws" symbol={recorded} events={events} /></QueryClientProvider>);
}

it("marks the arm the recording returned from", async () => {
  show(recorded, returnedAt(6));
  const item = await screen.findByRole("listitem", { name: "if at line 2" });
  expect(item.textContent).toContain("else 5–6 · taken (returned at line 6)");
  expect(item.textContent).not.toContain("Path not recorded.");
});

it("does not infer from lines once the definition moved", async () => {
  show({ ...recorded, startLine: 4, endLine: 12 }, returnedAt(6));
  expect((await screen.findByRole("note")).textContent).toContain("cannot be inferred");
  expect((await screen.findByRole("listitem", { name: "if at line 2" })).textContent).toContain("Path not recorded.");
});

it("marks arms not taken when the call's executed lines were recorded", async () => {
  show(recorded, [{ type: "return", line: 3, metadata: { linesExecuted: [2, 3] } } as unknown as TraceEvent]);
  const item = await screen.findByRole("listitem", { name: "if at line 2" });
  expect(item.textContent).toContain("if n < 0 3–3 · taken");
  expect(item.textContent).toContain("else 5–6 · not taken");
});
