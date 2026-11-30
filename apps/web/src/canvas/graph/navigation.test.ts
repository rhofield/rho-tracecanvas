import { describe, expect, it } from "vitest";
import { buildInvocationTree } from "./invocationTree";
import { resolveScope, openInvocation, invocationChoices } from "./navigation";
import { projectWorkflow } from "./projection";
import { traceFromCalls } from "./testTrace";

const tree = buildInvocationTree(traceFromCalls([
  { id: "root", fn: "main" },
  { id: "first", fn: "step", parent: "root", callSite: "loop" },
  { id: "second", fn: "step", parent: "root", callSite: "loop" },
  { id: "nested", fn: "check", parent: "second" },
]));

describe("workflow navigation", () => {
  it("resolves missing scopes to the first root and handles empty recordings", () => {
    expect(resolveScope(tree, "missing")?.invocation.id).toBe("root");
    expect(resolveScope(buildInvocationTree({ invocations: [] }), "missing")).toBeUndefined();
  });

  it("requires an explicit invocation for repeated calls even when only one has children", () => {
    const group = projectWorkflow(tree, "root").nodes[0];
    expect(invocationChoices(tree, group).map((node) => node.invocation.id)).toEqual(["first", "second"]);
    expect(openInvocation(tree, "root", group)).toBeUndefined();
    expect(openInvocation(tree, "root", group, "second")?.invocation.id).toBe("second");
  });

  it("rejects leaves, missing choices and invocations outside the current scope", () => {
    const group = projectWorkflow(tree, "root").nodes[0];
    expect(openInvocation(tree, "root", group, "first")).toBeUndefined();
    expect(openInvocation(tree, "root", group, "missing")).toBeUndefined();
    expect(openInvocation(tree, "second", group, "second")).toBeUndefined();
  });

  it("opens a single nested invocation directly by its actual invocation id", () => {
    const singleTree = buildInvocationTree(traceFromCalls([
      { id: "r", fn: "main" },
      { id: "child", fn: "step", parent: "r" },
      { id: "leaf", fn: "check", parent: "child" },
    ]));
    expect(openInvocation(singleTree, "r", projectWorkflow(singleTree, "r").nodes[0])?.invocation.id).toBe("child");
  });
});
