import type { CodebaseGraph } from "./codebaseGraph";

/** Top-level node (module or folder) the user is focused on, and how many hops of neighbours to keep. */
export interface Focus { id: string; depth: number; }

export const MAX_FOCUS_DEPTH = 5;

/**
 * Only the focused module or folder and the nodes within `depth` hops of it,
 * following edges in either direction. A call between two functions counts as
 * a hop between their modules; kept modules keep their functions.
 */
export function focusGraph(graph: CodebaseGraph, focus: Focus | undefined): CodebaseGraph {
  if (!focus || !graph.nodes.some(n => n.id === focus.id && n.kind !== "symbol")) return graph;
  const topOf = new Map(graph.nodes.map(n => [n.id, n.kind === "symbol" ? n.parentId : n.id]));
  const neighbours = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (a === b) return;
    if (!neighbours.has(a)) neighbours.set(a, new Set());
    neighbours.get(a)!.add(b);
  };
  for (const edge of graph.edges) {
    const source = topOf.get(edge.source), target = topOf.get(edge.target);
    if (source && target) { link(source, target); link(target, source); }
  }
  const kept = new Set([focus.id]);
  let frontier = [focus.id];
  for (let hop = 0; hop < focus.depth && frontier.length > 0; hop++) {
    const next: string[] = [];
    for (const id of frontier) for (const n of neighbours.get(id) ?? []) if (!kept.has(n)) { kept.add(n); next.push(n); }
    frontier = next;
  }
  const nodes = graph.nodes.filter(n => kept.has(topOf.get(n.id)!));
  const drawn = new Set(nodes.map(n => n.id));
  return { nodes, edges: graph.edges.filter(e => drawn.has(e.source) && drawn.has(e.target)) };
}
