import { expect, it } from "vitest";
import type { CodebaseEdge, CodebaseGraph, CodebaseNode } from "./codebaseGraph";
import { focusGraph } from "./focus";

const mod = (path: string): CodebaseNode => ({ id: `module:${path}`, kind: "module", path, label: path, symbolCount: 0, expanded: false });
const edge = (kind: CodebaseEdge["kind"], source: string, target: string): CodebaseEdge => ({ id: `${kind}:${source}->${target}`, kind, source, target, count: 1 });
// a → b → c → d, and e on its own; b and c are open with one function each, f in b calling g in c.
const graph: CodebaseGraph = {
  nodes: [mod("a"), mod("b"), mod("c"), mod("d"), mod("e"),
    { id: "f", kind: "symbol", parentId: "module:b", label: "f", symbol: {} as never },
    { id: "g", kind: "symbol", parentId: "module:c", label: "g", symbol: {} as never }],
  edges: [edge("import", "module:a", "module:b"), edge("import", "module:c", "module:d"), edge("call", "f", "g")],
};
const ids = (g: CodebaseGraph) => g.nodes.map(n => n.id);

it("keeps the focused node and its neighbours in both directions, a call counting as a hop", () => {
  expect(ids(focusGraph(graph, { id: "module:b", depth: 1 }))).toEqual(["module:a", "module:b", "module:c", "f", "g"]);
  expect(ids(focusGraph(graph, { id: "module:a", depth: 2 }))).toEqual(["module:a", "module:b", "module:c", "f", "g"]);
  expect(ids(focusGraph(graph, { id: "module:a", depth: 3 }))).toEqual(["module:a", "module:b", "module:c", "module:d", "f", "g"]);
});

it("keeps only edges between kept nodes", () => {
  expect(focusGraph(graph, { id: "module:a", depth: 1 }).edges.map(e => e.id)).toEqual(["import:module:a->module:b"]);
});

it("shows just the node when it has no neighbours, and everything when the focus is gone", () => {
  expect(ids(focusGraph(graph, { id: "module:e", depth: 3 }))).toEqual(["module:e"]);
  expect(focusGraph(graph, { id: "module:gone", depth: 1 })).toBe(graph);
  expect(focusGraph(graph, undefined)).toBe(graph);
});
