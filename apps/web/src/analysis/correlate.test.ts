import { expect, it } from "vitest";
import type { Symbol as CodeSymbol } from "@rho-tracecanvas/contracts";
import { StaticIndex } from "./correlate";

const sym = (id: string, startLine: number, endLine: number, extra: Partial<CodeSymbol> = {}): CodeSymbol => ({
  id, revisionId: "working-tree", language: "python", name: id.split("::")[1], qualifiedName: id.split("::")[1],
  kind: "function", filePath: "m.py", startLine, endLine, ...extra,
});

const index = new StaticIndex([
  sym("py:m.py::total", 3, 8, { signature: "def total(items)", docstring: "Sum it." }),
  sym("py:m.py::<lambda>@20", 20, 20),
  sym("py:m.py::<lambda>@40", 40, 40),
]);

it("matches a recorded symbol to the same static definition", () => {
  const match = index.correlate(sym("py:m.py::total", 3, 8));
  expect(match).toMatchObject({ status: "exact", symbol: { docstring: "Sum it.", signature: "def total(items)" } });
});

it("reports definitions whose lines changed since recording", () => {
  expect(index.correlate(sym("py:m.py::total", 1, 4)).status).toBe("moved");
});

it("finds the nearest lambda when its line shifted", () => {
  const match = index.correlate(sym("py:m.py::<lambda>@37", 37, 37));
  expect(match).toMatchObject({ status: "moved", symbol: { id: "py:m.py::<lambda>@40" } });
});

it("reports symbols that no longer exist", () => {
  expect(index.correlate(sym("py:m.py::gone", 1, 2))).toEqual({ status: "missing" });
});
