import type { ELK as ElkInstance } from "elkjs/lib/elk-api";
import type { WorkflowGraph } from "../graph/projection";

export const WORKFLOW_NODE_WIDTH = 240;
export const WORKFLOW_NODE_HEIGHT = 96;
export type WorkflowPositions = Map<string, { x: number; y: number }>;

/** Above this many nodes a layered layout gets slow and unreadable; lay calls out in rows instead. */
export const SEQUENCE_LAYOUT_THRESHOLD = 400;
/** Longer scopes wrap their layers into rows so they fit a screen instead of one very long line. */
export const WRAP_THRESHOLD = 16;
const ROW_LENGTH = 8;
const GAP_X = 80;
const GAP_Y = 48;

let elk: Promise<ElkInstance> | undefined;

/** ELK in a Web Worker so arranging a large scope never freezes the page; in-thread where workers are missing (tests). */
export function getElk(): Promise<ElkInstance> {
  elk ??= typeof Worker === "undefined"
    ? import("elkjs/lib/elk.bundled.js").then(({ default: ELK }) => new ELK())
    : Promise.all([import("elkjs/lib/elk-api.js"), import("elkjs/lib/elk-worker.min.js?url")])
      .then(([{ default: ELK }, { default: workerUrl }]) => new ELK({ workerUrl }));
  return elk;
}

/** Rows of calls in execution order (first call first), wrapping like text. */
export function sequenceLayout(graph: WorkflowGraph): WorkflowPositions {
  return new Map(graph.nodes.map(({ id }, i) => {
    const row = Math.floor(i / ROW_LENGTH);
    const column = row % 2 === 0 ? i % ROW_LENGTH : ROW_LENGTH - 1 - (i % ROW_LENGTH);
    return [id, { x: column * (WORKFLOW_NODE_WIDTH + GAP_X), y: row * (WORKFLOW_NODE_HEIGHT + GAP_Y) }];
  }));
}

const TREE_GAP_Y = 24;

/**
 * Call trees read left to right by depth and top to bottom in execution
 * order: each leaf takes the next row and a caller sits level with its first
 * call. Linear time, so large trees never wait on ELK.
 */
export function treeLayout(graph: WorkflowGraph): WorkflowPositions {
  const children = new Map<string, string[]>();
  const hasParent = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.type !== "call") continue;
    const list = children.get(edge.source) ?? [];
    list.push(edge.target);
    children.set(edge.source, list);
    hasParent.add(edge.target);
  }
  const positions: WorkflowPositions = new Map();
  let row = 0;
  for (const root of graph.nodes) {
    if (hasParent.has(root.id)) continue;
    // Iterative pre-order walk: deep call stacks must not overflow the JS stack.
    const stack: [string, number][] = [[root.id, 0]];
    while (stack.length > 0) {
      const [id, depth] = stack.pop()!;
      if (positions.has(id)) continue;
      positions.set(id, { x: depth * (WORKFLOW_NODE_WIDTH + GAP_X), y: row * (WORKFLOW_NODE_HEIGHT + TREE_GAP_Y) });
      const kids = children.get(id) ?? [];
      if (kids.length === 0) row += 1;
      for (let i = kids.length - 1; i >= 0; i--) stack.push([kids[i], depth + 1]);
    }
  }
  return positions;
}

/** Layout only topology: labels, execution status and replay events cannot move nodes. */
export async function layoutWorkflow(graph: WorkflowGraph): Promise<WorkflowPositions> {
  if (graph.nodes.length === 0) return new Map();
  if (graph.kind === "tree") return treeLayout(graph);
  if (graph.nodes.length > SEQUENCE_LAYOUT_THRESHOLD) return sequenceLayout(graph);

  const result = await (await getElk()).layout({
    id: "workflow",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.spacing.nodeNode": "48",
      "elk.layered.spacing.nodeNodeBetweenLayers": "80",
      "elk.randomSeed": "1",
      ...(graph.nodes.length > WRAP_THRESHOLD
        ? { "elk.layered.wrapping.strategy": "MULTI_EDGE", "elk.aspectRatio": "1.6" }
        : {}),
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
