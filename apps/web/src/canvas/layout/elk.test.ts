import { describe, expect, it } from "vitest";
import type { WorkflowGraph } from "../graph/projection";
import { layoutWorkflow, SEQUENCE_LAYOUT_THRESHOLD, WORKFLOW_NODE_WIDTH, WORKFLOW_NODE_HEIGHT } from "./elk";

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

  const chain = (n: number) => {
    const ids = Array.from({ length: n }, (_, i) => `n${i}`);
    return graph(ids, ids.slice(1).map((id, i) => [ids[i], id] as [string, string]));
  };

  it("arranges 100 nodes within the 1 s rendering budget", async () => {
    const started = performance.now();
    const positions = await layoutWorkflow(chain(100));
    expect(positions.size).toBe(100);
    expect(performance.now() - started).toBeLessThan(1000);
    // Wrapped into rows rather than one 30,000 px line.
    const xs = [...positions.values()].map(p => p.x), ys = [...positions.values()].map(p => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(8000);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(WORKFLOW_NODE_HEIGHT * 3);
  });

  it("lays very large scopes out in execution-order rows without overlaps", async () => {
    const n = SEQUENCE_LAYOUT_THRESHOLD + 100;
    const started = performance.now();
    const positions = await layoutWorkflow(chain(n));
    expect(performance.now() - started).toBeLessThan(100);
    expect(positions.size).toBe(n);
    const cells = new Set([...positions.values()].map(p => `${p.x},${p.y}`));
    expect(cells.size).toBe(n);
    // Rows snake so consecutive calls stay next to each other.
    const first = positions.get("n7")!, second = positions.get("n8")!;
    expect(second.x).toBe(first.x);
    expect(second.y).toBeGreaterThan(first.y + WORKFLOW_NODE_HEIGHT);
  });
});
