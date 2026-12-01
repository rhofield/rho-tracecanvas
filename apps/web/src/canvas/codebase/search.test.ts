import { expect, it } from "vitest";
import type { Symbol as CodeSymbol } from "@rho-tracecanvas/contracts";
import type { CodebaseGraph } from "./codebaseGraph";
import { searchMatches } from "./search";

const sym = (filePath: string, qualifiedName: string): CodeSymbol => ({ id: `${filePath}::${qualifiedName}`, revisionId: "r", language: "python", name: qualifiedName,
  qualifiedName, kind: "function", filePath, startLine: 1, endLine: 2 });
const symbols = [sym("app/orders.py", "price_order"), sym("app/orders.py", "price_order.<locals>.<lambda>"), sym("lib/util.py", "slugify"), sym("lib/tax.py", "add_tax")];
const graph: CodebaseGraph = {
  nodes: [
    { id: "module:app/orders.py", kind: "module", path: "app/orders.py", label: "app/orders.py", symbolCount: 1, expanded: true },
    { id: "app/orders.py::price_order", kind: "symbol", parentId: "module:app/orders.py", label: "price_order", symbol: symbols[0] },
    { id: "folder:lib", kind: "folder", path: "lib", label: "lib/", moduleCount: 2 },
  ],
  edges: [],
};
const paths = ["app/orders.py", "lib/util.py", "lib/tax.py"];

it("matches nothing special for an empty query", () => {
  expect(searchMatches(graph, "  ", paths, symbols)).toBeUndefined();
});

it("matches modules by path or by a function inside, case-insensitively", () => {
  expect([...searchMatches(graph, "ORDERS", paths, symbols)!]).toEqual(["module:app/orders.py"]);
  expect([...searchMatches(graph, "price", paths, symbols)!]).toEqual(["module:app/orders.py", "app/orders.py::price_order"]);
  expect([...searchMatches(graph, "lambda", paths, symbols)!]).toEqual([]);
});

it("matches a folder by its path or anything under it", () => {
  expect([...searchMatches(graph, "lib/", paths, symbols)!]).toEqual(["folder:lib"]);
  expect([...searchMatches(graph, "add_tax", paths, symbols)!]).toEqual(["folder:lib"]);
});
