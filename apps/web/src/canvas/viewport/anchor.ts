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

export interface Rect { x: number; y: number; width: number; height: number }

/**
 * Whether a node (flow coordinates) sits comfortably inside a canvas of
 * `size` pixels, at least `margin` pixels from every edge.
 */
export function comfortablyInView(viewport: Viewport, size: { width: number; height: number }, node: Rect, margin = 48): boolean {
  const left = node.x * viewport.zoom + viewport.x, top = node.y * viewport.zoom + viewport.y;
  const right = left + node.width * viewport.zoom, bottom = top + node.height * viewport.zoom;
  return left >= margin && top >= margin && right <= size.width - margin && bottom <= size.height - margin;
}
