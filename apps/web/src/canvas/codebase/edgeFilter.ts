import type { CodebaseEdge } from "./codebaseGraph";

/** Which edges the codebase canvas draws. Layout always uses every edge, so toggling never moves nodes. */
export interface EdgeFilter {
  imports: boolean;
  calls: boolean;
  /** Only edges touching the hovered node, or the selected one when nothing is hovered. */
  onlyActive: boolean;
}

export const ALL_EDGES: EdgeFilter = { imports: true, calls: true, onlyActive: false };

/**
 * Whether to draw `edge`. With `onlyActive`, an edge shows when either end is
 * the active node or sits inside it (a function in an open module); with no
 * active node, none show.
 */
export function edgeShown(edge: CodebaseEdge, filter: EdgeFilter, active: string | undefined, parentOf: ReadonlyMap<string, string>): boolean {
  if (!(edge.kind === "import" ? filter.imports : filter.calls)) return false;
  if (!filter.onlyActive) return true;
  if (active === undefined) return false;
  return [edge.source, edge.target].some(end => end === active || parentOf.get(end) === active);
}
