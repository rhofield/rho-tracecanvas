import type { InvocationNode, InvocationTree } from "../canvas/graph/invocationTree";
import type { WorkflowGraph } from "../canvas/graph/projection";
import type { ExecutionSnapshot } from "./timeline";

export type NodeExecutionState = "pending" | "active" | "completed" | "failed";

export interface NodeReplayState {
  state: NodeExecutionState;
  /** Whether any grouped invocation observed an exception so far. */
  exception: boolean;
  /** How many grouped invocations have been called so far. */
  reached: number;
}

/** Replay state projected onto one workflow graph (one scope). */
export interface GraphReplay {
  nodes: ReadonlyMap<string, NodeReplayState>;
  /** Edges whose transition has happened at the cursor. */
  traversedEdgeIds: ReadonlySet<string>;
  /** The edge into the most recently called drawn invocation. */
  latestEdgeId?: string;
  /** The graph node the most recent event happened in (directly or in a nested call). */
  currentNodeId?: string;
  /** The invocation of the most recent event is itself drawn in this graph, not only an ancestor of it. */
  currentInvocationDrawn?: boolean;
}

/**
 * Map execution state onto a projected workflow. Events in calls that are not
 * drawn are attributed to their nearest drawn ancestor, so a node stays active
 * while anything hidden inside it runs.
 */
export function mapReplayToGraph(graph: WorkflowGraph, tree: InvocationTree, execution: ExecutionSnapshot): GraphReplay {
  const nodeOfInvocation = new Map<string, string>();
  const nodes = new Map<string, NodeReplayState>();
  for (const node of graph.nodes) {
    let active = false, failed = false, completed = false, exception = false, reached = 0;
    for (const id of node.invocationIds) {
      nodeOfInvocation.set(id, node.id);
      const called = tree.byId.get(id)?.callEventId;
      if (called ? execution.calledEventIds.has(called) : execution.completedInvocationIds.has(id) || execution.failedInvocationIds.has(id) || execution.activeInvocationIds.has(id)) reached += 1;
      active ||= execution.activeInvocationIds.has(id);
      failed ||= execution.failedInvocationIds.has(id);
      completed ||= execution.completedInvocationIds.has(id);
      exception ||= execution.exceptionInvocationIds.has(id);
    }
    const state: NodeExecutionState = active ? "active" : failed ? "failed" : completed ? "completed" : "pending";
    nodes.set(node.id, { state, exception, reached });
  }

  const traversedEdgeIds = new Set<string>();
  const edgeOfEvent = new Map<string, string>();
  for (const edge of graph.edges) {
    for (const eventId of edge.eventIds) {
      edgeOfEvent.set(eventId, edge.id);
      if (execution.calledEventIds.has(eventId)) traversedEdgeIds.add(edge.id);
    }
  }

  // The latest edge is the one whose call happened most recently.
  let latestEdgeId: string | undefined;
  let latestSequence = -Infinity;
  for (const [eventId, edgeId] of edgeOfEvent) {
    if (!execution.calledEventIds.has(eventId)) continue;
    const sequence = sequenceOfEvent(tree, eventId);
    if (sequence !== undefined && sequence > latestSequence) { latestSequence = sequence; latestEdgeId = edgeId; }
  }

  const lastInvocation = execution.lastEvent && tree.byId.get(execution.lastEvent.invocationId);
  const drawn = lastInvocation && nearestDrawn(lastInvocation, nodeOfInvocation);
  return {
    nodes, traversedEdgeIds, latestEdgeId,
    currentNodeId: drawn && nodeOfInvocation.get(drawn.invocation.id),
    currentInvocationDrawn: drawn !== undefined && drawn === lastInvocation,
  };
}

/** The ancestor-or-self of `node` drawn in this graph, if any. */
function nearestDrawn(node: InvocationNode, drawn: ReadonlyMap<string, string>): InvocationNode | undefined {
  for (let current: InvocationNode | undefined = node; current; current = current.parent) {
    if (drawn.has(current.invocation.id)) return current;
  }
  return undefined;
}

/** Call event ids are `call` events of invocations; edges only carry those. */
function sequenceOfEvent(tree: InvocationTree, eventId: string): number | undefined {
  return callSequences(tree).get(eventId);
}

const sequenceCache = new WeakMap<InvocationTree, Map<string, number>>();
function callSequences(tree: InvocationTree): Map<string, number> {
  let map = sequenceCache.get(tree);
  if (!map) {
    map = new Map();
    for (const node of tree.byId.values()) if (node.callEventId && node.callSequence !== undefined) map.set(node.callEventId, node.callSequence);
    sequenceCache.set(tree, map);
  }
  return map;
}
