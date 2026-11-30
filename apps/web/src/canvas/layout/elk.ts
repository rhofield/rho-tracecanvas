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

/** Layout only topology: labels, execution status and replay events cannot move nodes. */
export async function layoutWorkflow(graph: WorkflowGraph): Promise<WorkflowPositions> {
  if (graph.nodes.length === 0) return new Map();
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
