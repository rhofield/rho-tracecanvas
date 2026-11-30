import type { Invocation } from "@codeflow/contracts";
import type { InvocationNode, InvocationTree } from "./invocationTree";

/** A visual node: one invocation, or a group of repeated invocations from the same call site. */
export interface WorkflowNode {
  id: string;
  symbolId: string;
  label: string;
  /** Invocations represented by this node, in execution order. */
  invocationIds: string[];
  count: number;
  /** "raised" if any grouped invocation raised, else "running"/"incomplete" if any, else "returned". */
  status: Invocation["status"];
  /** True if any grouped invocation has nested calls (can be opened as its own workflow). */
  hasChildren: boolean;
  /** `call` event ids of the grouped invocations, for replay mapping. */
  eventIds: string[];
}

export interface WorkflowEdge {
  id: string;
  type: "next";
  source: string;
  target: string;
  /** How many times execution moved from source to target. */
  count: number;
  /** `call` event ids of the target invocations reached through this edge. */
  eventIds: string[];
}

export interface WorkflowGraph {
  rootInvocationId: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

/**
 * Project the immediate children of a root invocation into an execution workflow.
 *
 * Repeated calls are grouped by call site (falling back to symbol when the
 * call site is unknown), never by name alone. Edges are execution-order
 * (`next`) transitions between consecutive calls; they say nothing about data
 * dependency. Consecutive calls into the same group do not produce self-loops.
 */
export function projectWorkflow(tree: InvocationTree, rootInvocationId: string): WorkflowGraph {
  const root = tree.byId.get(rootInvocationId);
  if (!root) throw new Error(`Unknown invocation: ${rootInvocationId}`);

  const nodes = new Map<string, WorkflowNode>();
  const edges = new Map<string, WorkflowEdge>();
  let previous: WorkflowNode | undefined;

  for (const child of root.children) {
    const key = groupKey(child);
    let node = nodes.get(key);
    if (!node) {
      node = {
        id: key,
        symbolId: child.invocation.symbolId,
        label: child.symbol?.name ?? child.invocation.symbolId,
        invocationIds: [],
        count: 0,
        status: "returned",
        hasChildren: false,
        eventIds: [],
      };
      nodes.set(key, node);
    }
    node.invocationIds.push(child.invocation.id);
    node.count += 1;
    node.status = mergeStatus(node.status, child.invocation.status);
    node.hasChildren ||= child.children.length > 0;
    if (child.callEventId) node.eventIds.push(child.callEventId);

    if (previous && previous !== node) {
      const edgeId = `${previous.id}->${node.id}`;
      let edge = edges.get(edgeId);
      if (!edge) {
        edge = { id: edgeId, type: "next", source: previous.id, target: node.id, count: 0, eventIds: [] };
        edges.set(edgeId, edge);
      }
      edge.count += 1;
      if (child.callEventId) edge.eventIds.push(child.callEventId);
    }
    previous = node;
  }

  return { rootInvocationId, nodes: [...nodes.values()], edges: [...edges.values()] };
}

function groupKey(node: InvocationNode): string {
  const { callSiteId, symbolId } = node.invocation;
  return callSiteId ? `site:${callSiteId}` : `symbol:${symbolId}`;
}

const STATUS_PRIORITY: Record<Invocation["status"], number> = {
  returned: 0,
  running: 1,
  incomplete: 2,
  raised: 3,
};

function mergeStatus(a: Invocation["status"], b: Invocation["status"]): Invocation["status"] {
  return STATUS_PRIORITY[b] > STATUS_PRIORITY[a] ? b : a;
}
