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
  /** The most recent transition into the current scope's latest call. */
  latestEdgeId?: string;
  /** The graph node the most recent event happened in (directly or in a nested call). */
  currentNodeId?: string;
}

/**
 * Map execution state onto a projected workflow. Events in nested calls are
 * attributed to the scope child that contains them, so a node stays active
 * while anything inside it runs.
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

  let latestEdgeId: string | undefined;
  const root = tree.byId.get(graph.rootInvocationId);
  for (const child of root?.children ?? []) {
    if (!child.callEventId || !execution.calledEventIds.has(child.callEventId)) break;
    latestEdgeId = edgeOfEvent.get(child.callEventId);
  }

  const lastInvocation = execution.lastEvent && tree.byId.get(execution.lastEvent.invocationId);
  const scopeChild = lastInvocation && childWithin(lastInvocation, graph.rootInvocationId);
  return { nodes, traversedEdgeIds, latestEdgeId, currentNodeId: scopeChild && nodeOfInvocation.get(scopeChild.invocation.id) };
}

/** The ancestor-or-self of `node` that is a direct child of `rootId`, if any. */
function childWithin(node: InvocationNode, rootId: string): InvocationNode | undefined {
  for (let current: InvocationNode | undefined = node; current; current = current.parent) {
    if (current.parent?.invocation.id === rootId) return current;
  }
  return undefined;
}
