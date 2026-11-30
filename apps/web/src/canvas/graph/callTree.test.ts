import { describe, expect, it } from "vitest";
import { buildInvocationTree } from "./invocationTree";
import { openInvocation } from "./navigation";
import { projectCallTree } from "./projection";
import { type CallSpec, traceFromCalls } from "./testTrace";
import { treeLayout } from "../layout/elk";

// The shape of test_checkout_totals_an_order in examples/basic_project.
const checkout: CallSpec[] = [
  { id: "test", fn: "test_checkout" },
  { id: "mk", fn: "make_order", parent: "test", callSite: "t1" },
  { id: "co", fn: "checkout", parent: "test", callSite: "t2" },
  { id: "po", fn: "parse_order", parent: "co", callSite: "c1" },
  { id: "pl1", fn: "parse_line", parent: "po", callSite: "p1" },
  { id: "pl2", fn: "parse_line", parent: "po", callSite: "p1" },
  { id: "vo", fn: "validate_order", parent: "co", callSite: "c2" },
  { id: "pr", fn: "price_order", parent: "co", callSite: "c3" },
  { id: "st", fn: "subtotal", parent: "pr", callSite: "r1" },
  { id: "ad", fn: "apply_discount", parent: "pr", callSite: "r2" },
  { id: "at", fn: "add_tax", parent: "pr", callSite: "r3" },
];
const tree = buildInvocationTree(traceFromCalls(checkout));

describe("projectCallTree", () => {
  it("draws the root and every nested call with caller-to-callee edges", () => {
    const graph = projectCallTree(tree, "test");
    expect(graph.kind).toBe("tree");
    expect(graph.nodes.map((n) => [n.label, n.depth, n.count])).toEqual([
      ["test_checkout", 0, 1],
      ["make_order", 1, 1], ["checkout", 1, 1],
      ["parse_order", 2, 1], ["validate_order", 2, 1], ["price_order", 2, 1],
      ["parse_line", 3, 2], ["subtotal", 3, 1], ["apply_discount", 3, 1], ["add_tax", 3, 1],
    ]);
    const label = new Map(graph.nodes.map((n) => [n.id, n.label]));
    expect(graph.edges.every((e) => e.type === "call")).toBe(true);
    expect(graph.edges.map((e) => `${label.get(e.source)}>${label.get(e.target)}`)).toContain("price_order>add_tax");
    expect(graph.edges.find((e) => label.get(e.target) === "parse_line")).toMatchObject({ count: 2, eventIds: ["ev:pl1:call", "ev:pl2:call"] });
    const byLabel = new Map(graph.nodes.map((n) => [n.label, n]));
    expect(byLabel.get("checkout")).toMatchObject({ hasChildren: true, expanded: true });
    expect(byLabel.get("add_tax")).toMatchObject({ hasChildren: false });
  });

  it("merges the children of grouped invocations under their group", () => {
    const loop = buildInvocationTree(traceFromCalls([
      { id: "r", fn: "main" },
      { id: "a", fn: "step", parent: "r", callSite: "loop" },
      { id: "a1", fn: "check", parent: "a", callSite: "k" },
      { id: "b", fn: "step", parent: "r", callSite: "loop" },
      { id: "b1", fn: "check", parent: "b", callSite: "k" },
    ]));
    const graph = projectCallTree(loop, "r");
    expect(graph.nodes.map((n) => [n.label, n.invocationIds])).toEqual([["main", ["r"]], ["step", ["a", "b"]], ["check", ["a1", "b1"]]]);
  });

  it("folds deeper levels past the node limit instead of dropping them silently", () => {
    const graph = projectCallTree(tree, "test", 4);
    expect(graph.nodes.map((n) => n.label)).toEqual(["test_checkout", "make_order", "checkout"]);
    const folded = graph.nodes.find((n) => n.label === "checkout")!;
    expect(folded).toMatchObject({ hasChildren: true });
    expect(folded.expanded).toBeUndefined();
  });

  it("projects a focused subtree and throws for an unknown root", () => {
    expect(projectCallTree(tree, "pr").nodes.map((n) => n.label)).toEqual(["price_order", "subtotal", "apply_discount", "add_tax"]);
    expect(() => projectCallTree(tree, "missing")).toThrow(/Unknown invocation/);
  });

  it("lets any nested call inside the scope be focused, but not the scope itself", () => {
    const graph = projectCallTree(tree, "test");
    const price = graph.nodes.find((n) => n.label === "price_order")!;
    expect(openInvocation(tree, "test", price)?.invocation.id).toBe("pr");
    expect(openInvocation(tree, "co", graph.nodes[0])).toBeUndefined();
    expect(openInvocation(tree, "pr", price)).toBeUndefined();
  });
});

describe("treeLayout", () => {
  it("places depth left to right and execution order top to bottom without overlaps", () => {
    const graph = projectCallTree(tree, "test");
    const positions = treeLayout(graph);
    const at = (label: string) => positions.get(graph.nodes.find((n) => n.label === label)!.id)!;
    expect(at("test_checkout").x).toBeLessThan(at("checkout").x);
    expect(at("checkout").x).toBeLessThan(at("price_order").x);
    expect(at("make_order").y).toBeLessThan(at("checkout").y);
    expect(at("parse_line").y).toBeLessThan(at("validate_order").y);
    expect(at("subtotal").y).toBeLessThan(at("add_tax").y);
    const keys = [...positions.values()].map((p) => `${p.x},${p.y}`);
    expect(new Set(keys).size).toBe(graph.nodes.length);
  });

  it("handles very deep call stacks", () => {
    const calls: CallSpec[] = [{ id: "c0", fn: "f0" }];
    for (let i = 1; i < 5000; i++) calls.push({ id: `c${i}`, fn: `f${i}`, parent: `c${i - 1}` });
    const deep = buildInvocationTree(traceFromCalls(calls));
    const graph = projectCallTree(deep, "c0", 10_000);
    expect(treeLayout(graph).size).toBe(5000);
  });
});
