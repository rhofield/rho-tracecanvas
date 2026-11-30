export interface Point { x: number; y: number }

/**
 * An SVG path along a laid-out route (start, bends, end) with rounded
 * corners, plus a label position at the middle of its longest segment.
 */
export function routedPath(points: readonly Point[], radius = 8): [string, number, number] {
  if (points.length === 0) return ["", 0, 0];
  let path = `M${points[0].x},${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [previous, corner, next] = [points[i - 1], points[i], points[i + 1]];
    const r = Math.min(radius, distance(previous, corner) / 2, distance(corner, next) / 2);
    const enter = toward(corner, previous, r), leave = toward(corner, next, r);
    path += ` L${enter.x},${enter.y} Q${corner.x},${corner.y} ${leave.x},${leave.y}`;
  }
  const last = points[points.length - 1];
  path += ` L${last.x},${last.y}`;
  let label = { x: points[0].x, y: points[0].y }, longest = -1;
  for (let i = 1; i < points.length; i++) {
    const length = distance(points[i - 1], points[i]);
    if (length > longest) {
      longest = length;
      label = { x: (points[i - 1].x + points[i].x) / 2, y: (points[i - 1].y + points[i].y) / 2 };
    }
  }
  return [path, label.x, label.y];
}

function distance(a: Point, b: Point) { return Math.hypot(b.x - a.x, b.y - a.y); }

function toward(from: Point, to: Point, length: number): Point {
  const d = distance(from, to);
  return d === 0 ? from : { x: from.x + ((to.x - from.x) / d) * length, y: from.y + ((to.y - from.y) / d) * length };
}
