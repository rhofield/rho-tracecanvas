import type { NodeChange } from "@xyflow/react";
import type { Point } from "./anchor";

/** Where the user has dragged nodes to, by node id; everything else stays where the layout put it. */
export type MovedNodes = ReadonlyMap<string, Point>;

/** Record drag moves from React Flow's node changes; returns the same map when nothing moved. */
export function applyMoves(moved: MovedNodes, changes: Iterable<NodeChange>): MovedNodes {
  let next: Map<string, Point> | undefined;
  for (const change of changes) {
    if (change.type !== "position" || !change.position) continue;
    next ??= new Map(moved);
    next.set(change.id, { x: change.position.x, y: change.position.y });
  }
  return next ?? moved;
}
