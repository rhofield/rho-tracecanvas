import { describe, expect, it, vi } from "vitest";
import type { WorkflowGraph } from "../graph/projection";
import { createPositionCache } from "./positions";

const graph = (): WorkflowGraph => ({
  rootInvocationId: "root",
  nodes: ["a", "b"].map((id) => ({ id, symbolId: id, label: id, invocationIds: [id], count: 1, status: "returned", hasChildren: false, eventIds: [id] })),
  edges: [{ id: "a->b", type: "next", source: "a", target: "b", count: 1, eventIds: ["b"] }],
});
const positions = () => new Map([["a", { x: 12, y: 34 }], ["b", { x: 56, y: 78 }]]);

describe("workflow position cache", () => {
  it("reuses positions when replay changes status, events, counts, labels or projection order", async () => {
    const layout = vi.fn(async () => positions());
    const cache = createPositionCache(layout);
    const first = await cache.getPositions("run-1", graph());
    const replay = graph();
    replay.nodes.reverse();
    replay.nodes[0] = { ...replay.nodes[0]!, status: "running", label: "changed", eventIds: [], count: 7, invocationIds: [] };
    replay.edges[0] = { ...replay.edges[0]!, eventIds: [], count: 8 };
    expect(await cache.getPositions("run-1", replay)).toBe(first);
    expect(layout).toHaveBeenCalledTimes(1);
  });

  it("isolates recording identity, root scope, and changed topology", async () => {
    const layout = vi.fn(async () => positions());
    const cache = createPositionCache(layout);
    await cache.getPositions("run-1", graph());
    await cache.getPositions("run-2", graph());
    await cache.getPositions("run-1", { ...graph(), rootInvocationId: "nested" });
    await cache.getPositions("run-1", { ...graph(), edges: [] });
    await cache.getPositions("run-1", { ...graph(), nodes: graph().nodes.slice(0, 1), edges: [] });
    expect(layout).toHaveBeenCalledTimes(5);
    await cache.getPositions("run-1", graph());
    expect(layout).toHaveBeenCalledTimes(5);
  });

  it("shares an in-flight layout for equivalent projections", async () => {
    let finish!: (value: ReturnType<typeof positions>) => void;
    const layout = vi.fn(() => new Promise<ReturnType<typeof positions>>((resolve) => { finish = resolve; }));
    const cache = createPositionCache(layout);
    const first = cache.getPositions("run", graph());
    const second = cache.getPositions("run", graph());
    finish(positions());
    expect(await second).toBe(await first);
    expect(layout).toHaveBeenCalledTimes(1);
  });

  it("allows a failed layout to be retried", async () => {
    const layout = vi.fn().mockRejectedValueOnce(new Error("layout failed")).mockResolvedValue(positions());
    const cache = createPositionCache(layout);
    await expect(cache.getPositions("run", graph())).rejects.toThrow("layout failed");
    await expect(cache.getPositions("run", graph())).resolves.toEqual(positions());
    expect(layout).toHaveBeenCalledTimes(2);
  });
});
