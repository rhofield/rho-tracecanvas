import { describe, expect, it } from "vitest";
import type { WorkflowGraph } from "../graph/projection";
import { layoutWorkflow, WORKFLOW_NODE_WIDTH, WORKFLOW_NODE_HEIGHT } from "./elk";

function graph(ids: string[], connections: [string, string][]): WorkflowGraph {
  return {
    rootInvocationId: "root",
    nodes: ids.map((id) => ({ id, symbolId: id, label: id, invocationIds: [id], count: 1,
      status: "returned", hasChildren: false, eventIds: [] })),
    edges: connections.map(([source, target], i) => ({ id: `e${i}`, source, target,
      type: "next", count: 1, eventIds: [] })),
  };
}

describe("layoutWorkflow", () => {
  it("places a directed chain left to right with room for the rendered nodes", async () => {
    const input = graph(["a", "b", "c"], [["a", "b"], ["b", "c"]]);
    const original = structuredClone(input);
    const positions = await layoutWorkflow(input);
    expect([...positions.keys()]).toEqual(["a", "b", "c"]);
    expect(positions.get("b")!.x).toBeGreaterThan(positions.get("a")!.x + WORKFLOW_NODE_WIDTH);
    expect(positions.get("c")!.x).toBeGreaterThan(positions.get("b")!.x + WORKFLOW_NODE_WIDTH);
    expect(input).toEqual(original);
    expect(await layoutWorkflow(input)).toEqual(positions);
  });

  it("separates branches and disconnected nodes without overlapping rectangles", async () => {
    const positions = [...(await layoutWorkflow(graph(["a", "b", "c", "d"],
      [["a", "b"], ["a", "c"]]))).values()];
    expect(positions).toHaveLength(4);
    for (let i = 0; i < positions.length; i++) {
      for (let j = i + 1; j < positions.length; j++) {
        const a = positions[i];
        const b = positions[j];
        expect(Math.abs(a.x - b.x) >= WORKFLOW_NODE_WIDTH ||
          Math.abs(a.y - b.y) >= WORKFLOW_NODE_HEIGHT).toBe(true);
      }
    }
  });

  it("handles grouped-call cycles with finite positions for every node", async () => {
    const positions = await layoutWorkflow(graph(["a", "b", "c"],
      [["a", "b"], ["b", "c"], ["c", "a"]]));
    expect(positions.size).toBe(3);
    for (const { x, y } of positions.values()) {
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
    }
  });

  it("returns no positions for an empty scope", async () => {
    expect(await layoutWorkflow(graph([], []))).toEqual(new Map());
  });
});
