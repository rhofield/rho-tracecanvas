import { describe, expect, it } from "vitest";
import { buildInvocationTree } from "./invocationTree";
import { projectWorkflow } from "./projection";
import { type CallSpec, traceFromCalls } from "./testTrace";

const project = (calls: CallSpec[], root = "root") =>
  projectWorkflow(buildInvocationTree(traceFromCalls(calls)), root);

describe("projectWorkflow", () => {
  it("turns a root's children into an ordered chain of next edges", () => {
    const graph = project([
      { id: "root", fn: "predict_endpoint" },
      { id: "v", fn: "validate", parent: "root", callSite: "s1" },
      { id: "v1", fn: "check", parent: "v" },
      { id: "p", fn: "predict", parent: "root", callSite: "s2" },
      { id: "r", fn: "respond", parent: "root", callSite: "s3" },
    ]);

    expect(graph.nodes.map((n) => n.label)).toEqual(["validate", "predict", "respond"]);
    expect(graph.nodes.map((n) => n.hasChildren)).toEqual([true, false, false]);
    expect(graph.edges.map((e) => [e.source, e.target, e.type])).toEqual([
      ["site:s1", "site:s2", "next"],
      ["site:s2", "site:s3", "next"],
    ]);
    expect(graph.nodes[1].eventIds).toEqual(["ev:p:call"]);
    expect(graph.edges[0].eventIds).toEqual(["ev:p:call"]);
  });

  it("groups loop iterations by call site with counts and a back edge", () => {
    const calls: CallSpec[] = [{ id: "root", fn: "process_all" }];
    for (let i = 0; i < 500; i++) {
      calls.push({ id: `v${i}`, fn: "validate", parent: "root", callSite: "loop:v" });
      calls.push({ id: `t${i}`, fn: "transform", parent: "root", callSite: "loop:t" });
    }
    const graph = project(calls);

    expect(graph.nodes.map((n) => [n.label, n.count])).toEqual([
      ["validate", 500],
      ["transform", 500],
    ]);
    expect(graph.nodes[0].invocationIds.slice(0, 2)).toEqual(["v0", "v1"]);
    const counts = Object.fromEntries(graph.edges.map((e) => [e.id, e.count]));
    expect(counts).toEqual({ "site:loop:v->site:loop:t": 500, "site:loop:t->site:loop:v": 499 });
  });

  it("keeps same-named calls from different call sites apart", () => {
    const graph = project([
      { id: "root", fn: "main" },
      { id: "a", fn: "save", parent: "root", callSite: "line10" },
      { id: "b", fn: "load", parent: "root", callSite: "line11" },
      { id: "c", fn: "save", parent: "root", callSite: "line12" },
    ]);
    expect(graph.nodes.map((n) => n.id)).toEqual(["site:line10", "site:line11", "site:line12"]);
  });

  it("falls back to symbol grouping without call sites and skips self-loops", () => {
    const graph = project([
      { id: "root", fn: "main" },
      { id: "a", fn: "step", parent: "root" },
      { id: "b", fn: "step", parent: "root" },
    ]);
    expect(graph.nodes).toHaveLength(1);
    expect(graph.nodes[0]).toMatchObject({ id: "symbol:sym:step", count: 2 });
    expect(graph.edges).toEqual([]);
  });

  it("marks a group as raised if any invocation raised", () => {
    const graph = project([
      { id: "root", fn: "main" },
      { id: "a", fn: "fetch", parent: "root", callSite: "s" },
      { id: "b", fn: "fetch", parent: "root", callSite: "s", status: "raised" },
      { id: "c", fn: "fetch", parent: "root", callSite: "s" },
    ]);
    expect(graph.nodes[0].status).toBe("raised");
  });

  it("projects a nested invocation as its own scope", () => {
    const graph = project(
      [
        { id: "root", fn: "main" },
        { id: "v", fn: "validate", parent: "root" },
        { id: "c1", fn: "check_type", parent: "v" },
        { id: "c2", fn: "check_range", parent: "v" },
      ],
      "v",
    );
    expect(graph.rootInvocationId).toBe("v");
    expect(graph.nodes.map((n) => n.label)).toEqual(["check_type", "check_range"]);
  });

  it("returns an empty graph for a leaf and throws for an unknown root", () => {
    expect(project([{ id: "root", fn: "main" }]).nodes).toEqual([]);
    expect(() => project([{ id: "root", fn: "main" }], "missing")).toThrow(/Unknown invocation/);
  });
});
