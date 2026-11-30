import type { WorkflowGraph } from "../graph/projection";

export type WorkflowPositions = Map<string, { x: number; y: number }>;
type LayoutWorkflow = (graph: WorkflowGraph) => Promise<WorkflowPositions>;

/** Replay metadata never participates in layout identity. */
export function workflowPositionKey(recordingId: string, graph: WorkflowGraph): string {
  return JSON.stringify([
    recordingId,
    graph.rootInvocationId,
    graph.nodes.map((node) => node.id).sort(),
    graph.edges.map((edge) => JSON.stringify([edge.source, edge.target])).sort(),
  ]);
}

/** Own one cache per mounted canvas so old recordings are released on unmount. */
export function createPositionCache(layout: LayoutWorkflow) {
  const layouts = new Map<string, Promise<WorkflowPositions>>();

  return {
    getPositions(recordingId: string, graph: WorkflowGraph): Promise<WorkflowPositions> {
      const key = workflowPositionKey(recordingId, graph);
      const cached = layouts.get(key);
      if (cached) return cached;

      const pending = layout(graph).catch((error: unknown) => {
        layouts.delete(key);
        throw error;
      });
      layouts.set(key, pending);
      return pending;
    },
  };
}
