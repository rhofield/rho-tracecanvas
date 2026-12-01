import { expect, it } from "vitest";
import type { CodebaseEdge } from "./codebaseGraph";
import { ALL_EDGES, edgeShown } from "./edgeFilter";

const imp: CodebaseEdge = { id: "i", kind: "import", source: "module:a", target: "module:b", count: 1 };
const call: CodebaseEdge = { id: "c", kind: "call", source: "a.f", target: "b.g", count: 1 };
const parentOf = new Map([["a.f", "module:a"], ["b.g", "module:b"]]);

it("hides imports or calls by kind", () => {
  expect(edgeShown(imp, ALL_EDGES, undefined, parentOf)).toBe(true);
  expect(edgeShown(imp, { ...ALL_EDGES, imports: false }, undefined, parentOf)).toBe(false);
  expect(edgeShown(call, { ...ALL_EDGES, calls: false }, undefined, parentOf)).toBe(false);
  expect(edgeShown(call, { ...ALL_EDGES, imports: false }, undefined, parentOf)).toBe(true);
});

it("with only-active, shows edges touching the active node or a function inside it", () => {
  const only = { ...ALL_EDGES, onlyActive: true };
  expect(edgeShown(imp, only, undefined, parentOf)).toBe(false);
  expect(edgeShown(imp, only, "module:b", parentOf)).toBe(true);
  expect(edgeShown(imp, only, "module:c", parentOf)).toBe(false);
  expect(edgeShown(call, only, "module:a", parentOf)).toBe(true);
  expect(edgeShown(call, only, "b.g", parentOf)).toBe(true);
  expect(edgeShown(imp, only, "a.f", parentOf)).toBe(false);
});
