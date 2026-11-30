import { expect, it } from "vitest";
import { Position } from "@xyflow/react";
import { executionPath } from "./executionPath";

it("routes a same-row return transition outside the 96px function cards", () => {
  const [path, labelX, labelY] = executionPath({ sourceX: 560, sourceY: 48, targetX: 0, targetY: 48, sourcePosition: Position.Right, targetPosition: Position.Left });
  // Source departs beyond the right edge; target approaches from beyond its left edge.
  // The middle segment and label clear both cards' top edge (y=0).
  expect(path).toBe("M560,48 C600,48 600,-48 560,-48 L0,-48 C-40,-48 -40,48 0,48");
  expect(labelX).toBe(280);
  expect(labelY).toBeLessThan(0);
});
it("keeps forward transitions on the normal Bezier path", () => {
  const [path, labelX, labelY] = executionPath({ sourceX: 240, sourceY: 48, targetX: 320, targetY: 48, sourcePosition: Position.Right, targetPosition: Position.Left });
  expect(path).toContain("C");
  expect(labelX).toBe(280);
  expect(labelY).toBe(48);
});
