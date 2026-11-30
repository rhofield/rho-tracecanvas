import ELK from "elkjs/lib/elk.bundled.js";
import type { WorkflowGraph } from "../graph/projection";

export const WORKFLOW_NODE_WIDTH = 240;
export const WORKFLOW_NODE_HEIGHT = 96;
export type WorkflowPositions = Map<string, { x: number; y: number }>;

const elk = new ELK();

/** Layout only topology: labels, execution status and replay events cannot move nodes. */
export async function layoutWorkflow(graph: WorkflowGraph): Promise<WorkflowPositions> {
  if (graph.nodes.length === 0) return new Map();

  const result = await elk.layout({
    id: "workflow",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.spacing.nodeNode": "48",
      "elk.layered.spacing.nodeNodeBetweenLayers": "80",
      "elk.randomSeed": "1",
    },
    children: graph.nodes.map(({ id }) => ({
      id,
      width: WORKFLOW_NODE_WIDTH,
      height: WORKFLOW_NODE_HEIGHT,
    })),
    edges: graph.edges.map(({ id, source, target }) => ({
      id,
      sources: [source],
      targets: [target],
    })),
  });

  return new Map((result.children ?? []).map(({ id, x, y }) => {
    if (x === undefined || y === undefined || !Number.isFinite(x) || !Number.isFinite(y)) {
      throw new Error(`ELK returned an invalid position for ${id}`);
    }
    return [id, { x, y }];
  }));
}
