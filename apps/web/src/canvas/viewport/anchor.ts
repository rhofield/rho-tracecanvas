export interface Viewport { x: number; y: number; zoom: number }
export interface Point { x: number; y: number }

/**
 * Shift the viewport so a node that moved from `before` to `after` (flow
 * coordinates) stays at the same place on screen, at the same zoom.
 */
export function keepAnchored(viewport: Viewport, before: Point, after: Point): Viewport {
  return {
    x: viewport.x + (before.x - after.x) * viewport.zoom,
    y: viewport.y + (before.y - after.y) * viewport.zoom,
    zoom: viewport.zoom,
  };
}
