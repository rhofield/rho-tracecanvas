import type { Invocation } from "@rho-tracecanvas/contracts";
import { compareExecutionOrder, type InvocationNode, type InvocationTree } from "./invocationTree";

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
  /** Call-tree graphs only: the nested calls are drawn in this same graph. */
  expanded?: boolean;
  /** Call-tree graphs only: how deep this node sits below the scope root (the root is 0). */
  depth?: number;
  /** `call` event ids of the grouped invocations, for replay mapping. */
  eventIds: string[];
}

export interface WorkflowEdge {
  id: string;
  /** `next`: execution moved from one sibling call to the next. `call`: the source called the target. */
  type: "next" | "call";
  source: string;
  target: string;
  /** How many times execution moved from source to target. */
  count: number;
  /** `call` event ids of the target invocations reached through this edge. */
  eventIds: string[];
}

export interface WorkflowGraph {
  rootInvocationId: string;
  /** `scope` (default): one level of calls. `tree`: the scope root and every nested call below it. */
  kind?: "scope" | "tree";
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

/** Past this many nodes deeper calls stay folded; double-click a node to focus on its subtree. */
export const CALL_TREE_NODE_LIMIT = 1500;

/**
 * Project a root invocation and everything it called into one call-tree graph.
 *
 * The root is a node of its own, and each node has `call` edges to the calls
 * it made, in execution order. Repeated calls are grouped by call site within
 * their caller's node, as in {@link projectWorkflow}, and the children of a
 * group are the merged children of its invocations. Levels are expanded
 * breadth-first until `limit` nodes are drawn; nodes left with undrawn
 * children have `hasChildren` set and `expanded` unset.
 */
export function projectCallTree(tree: InvocationTree, rootInvocationId: string, limit = CALL_TREE_NODE_LIMIT): WorkflowGraph {
  const root = tree.byId.get(rootInvocationId);
  if (!root) throw new Error(`Unknown invocation: ${rootInvocationId}`);
  const rootNode: WorkflowNode = {
    id: `root:${rootInvocationId}`,
    symbolId: root.invocation.symbolId,
    label: root.symbol?.name ?? root.invocation.symbolId,
    invocationIds: [rootInvocationId],
    count: 1,
    status: root.invocation.status,
    hasChildren: root.children.length > 0,
    eventIds: root.callEventId ? [root.callEventId] : [],
    depth: 0,
  };
  const nodes: WorkflowNode[] = [rootNode];
  const edges: WorkflowEdge[] = [];
  let level: { node: WorkflowNode; members: InvocationNode[] }[] = [{ node: rootNode, members: [root] }];

  while (level.length > 0 && nodes.length < limit) {
    const next: typeof level = [];
    for (const { node: parent, members } of level) {
      const calls = members.flatMap((member) => member.children).sort(compareExecutionOrder);
      if (calls.length === 0) continue;
      const groups = new Map<string, { node: WorkflowNode; members: InvocationNode[] }>();
      for (const call of calls) {
        const key = `${parent.id}/${groupKey(call)}`;
        let group = groups.get(key);
        if (!group) {
          group = {
            node: {
              id: key,
              symbolId: call.invocation.symbolId,
              label: call.symbol?.name ?? call.invocation.symbolId,
              invocationIds: [],
              count: 0,
              status: "returned",
              hasChildren: false,
              eventIds: [],
              depth: (parent.depth ?? 0) + 1,
            },
            members: [],
          };
          groups.set(key, group);
        }
        group.members.push(call);
        const node = group.node;
        node.invocationIds.push(call.invocation.id);
        node.count += 1;
        node.status = mergeStatus(node.status, call.invocation.status);
        node.hasChildren ||= call.children.length > 0;
        if (call.callEventId) node.eventIds.push(call.callEventId);
      }
      if (nodes.length + groups.size > limit) continue;
      parent.expanded = true;
      for (const group of groups.values()) {
        nodes.push(group.node);
        edges.push({
          id: `${parent.id}->${group.node.id}`,
          type: "call",
          source: parent.id,
          target: group.node.id,
          count: group.node.count,
          eventIds: [...group.node.eventIds],
        });
        if (group.node.hasChildren) next.push(group);
      }
    }
    level = next;
  }

  return { rootInvocationId, kind: "tree", nodes, edges };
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
