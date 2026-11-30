import { describe, expect, it } from "vitest";
import { buildInvocationTree, collectRecords, pathToRoot } from "./invocationTree";
import { traceFromCalls } from "./testTrace";

const ids = (nodes: { invocation: { id: string } }[]) => nodes.map((n) => n.invocation.id);

describe("buildInvocationTree", () => {
  it("nests children under parents in call order", () => {
    const tree = buildInvocationTree(
      traceFromCalls([
        { id: "test", fn: "test_predict" },
        { id: "a", fn: "validate", parent: "test" },
        { id: "a1", fn: "check", parent: "a" },
        { id: "b", fn: "predict", parent: "test" },
        { id: "c", fn: "respond", parent: "test" },
      ]),
    );

    expect(ids(tree.roots)).toEqual(["test"]);
    const root = tree.roots[0];
    expect(ids(root.children)).toEqual(["a", "b", "c"]);
    expect(ids(root.children[0].children)).toEqual(["a1"]);
    expect(tree.byId.get("a1")?.depth).toBe(2);
    expect(tree.byId.get("b")?.symbol?.name).toBe("predict");
    expect(tree.byId.get("b")?.callEventId).toBe("ev:b:call");
  });

  it("orders by call sequence even when records arrive out of order", () => {
    const lines = traceFromCalls([
      { id: "root", fn: "main" },
      { id: "first", fn: "one", parent: "root" },
      { id: "second", fn: "two", parent: "root" },
    ]);
    const tree = buildInvocationTree([...lines].reverse());
    expect(ids(tree.roots[0].children)).toEqual(["first", "second"]);
  });

  it("falls back to start time when call events are missing", () => {
    const records = collectRecords(
      traceFromCalls([
        { id: "root", fn: "main" },
        { id: "x", fn: "x", parent: "root" },
        { id: "y", fn: "y", parent: "root" },
      ]),
    );
    const tree = buildInvocationTree({ invocations: [...records.invocations].reverse() });
    expect(ids(tree.roots[0].children)).toEqual(["x", "y"]);
    expect(tree.byId.get("x")?.callSequence).toBeUndefined();
  });

  it("represents recursion as nested invocations of the same symbol", () => {
    const tree = buildInvocationTree(
      traceFromCalls([
        { id: "f3", fn: "fact" },
        { id: "f2", fn: "fact", parent: "f3" },
        { id: "f1", fn: "fact", parent: "f2" },
      ]),
    );
    const leaf = tree.byId.get("f1")!;
    expect(leaf.depth).toBe(2);
    expect(ids(pathToRoot(leaf))).toEqual(["f3", "f2", "f1"]);
  });

  it("promotes invocations with a missing parent to roots", () => {
    const tree = buildInvocationTree(
      traceFromCalls([
        { id: "root", fn: "main" },
        { id: "orphan", fn: "lost", parent: "not-recorded" },
      ]),
    );
    expect(ids(tree.roots)).toEqual(["root", "orphan"]);
  });

  it("breaks parent cycles in malformed traces instead of looping", () => {
    const records = collectRecords(
      traceFromCalls([
        { id: "a", fn: "a", parent: "b" },
        { id: "b", fn: "b", parent: "a" },
      ]),
    );
    const tree = buildInvocationTree(records);
    expect(tree.roots).toHaveLength(1);
    expect(tree.byId.size).toBe(2);
  });

  it("attaches each invocation's events in sequence order", () => {
    const tree = buildInvocationTree(traceFromCalls([{ id: "root", fn: "main" }]));
    expect(tree.byId.get("root")?.events.map((e) => e.type)).toEqual(["call"]);
  });
});
