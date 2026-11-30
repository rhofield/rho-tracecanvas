import { getBezierPath } from "@xyflow/react";

type PathInput = Parameters<typeof getBezierPath>[0];

/** Route returns above the cards so a grouped A → B → A stays legible. */
export function executionPath(input: PathInput): [string, number, number] {
  const { sourceX: sx, sourceY: sy, targetX: tx, targetY: ty } = input;
  if (tx <= sx) {
    // Cards are 96px high with centered handles. Leave another half-card of clearance.
    const lane = Math.min(sy, ty) - 96;
    const path = `M${sx},${sy} C${sx + 40},${sy} ${sx + 40},${lane} ${sx},${lane} L${tx},${lane} C${tx - 40},${lane} ${tx - 40},${ty} ${tx},${ty}`;
    return [path, (sx + tx) / 2, lane];
  }
  const [path, labelX, labelY] = getBezierPath({ ...input, curvature: 0.35 });
  return [path, labelX, labelY];
}
