import type { ElkExtendedEdge, ElkNode } from "elkjs/lib/elk-api";
import type { Point } from "../edges/routedPath";
import { getElk } from "../layout/elk";
import type { CodebaseGraph } from "./codebaseGraph";

export const MODULE_WIDTH = 240;
export const MODULE_HEIGHT = 64;
export const SYMBOL_WIDTH = 220;
export const SYMBOL_HEIGHT = 40;
/** Room for the module title above its functions. */
const HEADER = 44;

export interface CodebaseLayout {
  /** Positions are relative to the parent module for symbols, as React Flow expects for `parentId`. */
  boxes: Map<string, { x: number; y: number; width: number; height: number }>;
  /** ELK's orthogonal route for each edge (start, bends, end) in absolute canvas coordinates. */
  routes: Map<string, Point[]>;
}

/** Modules flow left to right along imports; an expanded module lays its own calls out inside it. */
export async function layoutCodebase(graph: CodebaseGraph): Promise<CodebaseLayout> {
  const modules = new Map<string, ElkNode>();
  for (const node of graph.nodes) {
    if (node.kind === "symbol") continue;
    modules.set(node.id, node.kind === "module" && node.expanded
      ? { id: node.id, children: [], layoutOptions: { "elk.padding": `[top=${HEADER},left=16,bottom=16,right=16]` } }
      : { id: node.id, width: MODULE_WIDTH, height: MODULE_HEIGHT });
  }
  for (const node of graph.nodes) {
    if (node.kind === "symbol") modules.get(node.parentId)?.children?.push({ id: node.id, width: SYMBOL_WIDTH, height: SYMBOL_HEIGHT });
  }
  // An expanded module with nothing to show keeps its collapsed size.
  for (const module of modules.values()) if (module.children?.length === 0) Object.assign(module, { children: undefined, width: MODULE_WIDTH, height: MODULE_HEIGHT });
  if (modules.size === 0) return { boxes: new Map(), routes: new Map() };
  const result = await (await getElk()).layout({
    id: "codebase",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.spacing.nodeNode": "32",
      "elk.layered.spacing.nodeNodeBetweenLayers": "72",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.spacing.edgeEdge": "12",
      "elk.spacing.edgeNode": "16",
      "elk.layered.spacing.edgeEdgeBetweenLayers": "12",
      "elk.layered.spacing.edgeNodeBetweenLayers": "16",
      // Routes in canvas coordinates; node positions stay relative to their module.
      "elk.json.edgeCoords": "ROOT",
      "elk.randomSeed": "1",
    },
    children: [...modules.values()],
    edges: graph.edges.map(({ id, source, target }) => ({ id, sources: [source], targets: [target] })),
  });
  const boxes: CodebaseLayout["boxes"] = new Map();
  const visit = (node: ElkNode) => {
    for (const child of node.children ?? []) {
      boxes.set(child.id, { x: child.x ?? 0, y: child.y ?? 0, width: child.width ?? MODULE_WIDTH, height: child.height ?? MODULE_HEIGHT });
      visit(child);
    }
  };
  visit(result);
  return { boxes, routes: routesOf(result.edges ?? []) };
}

/** Join an edge's sections into one point list; edges ELK could not route are left to the renderer. */
export function routesOf(edges: ElkExtendedEdge[]): Map<string, Point[]> {
  const routes = new Map<string, Point[]>();
  for (const edge of edges) {
    const points = (edge.sections ?? []).flatMap(({ startPoint, bendPoints = [], endPoint }, i) =>
      [...(i === 0 ? [startPoint] : []), ...bendPoints, endPoint]);
    if (points.length >= 2 && points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) routes.set(edge.id, points.map(({ x, y }) => ({ x, y })));
  }
  return routes;
}
