import { expect, it } from "vitest";
import { routedPath } from "./routedPath";

it("draws a straight route as one line with the label at its middle", () => {
  expect(routedPath([{ x: 0, y: 0 }, { x: 100, y: 0 }])).toEqual(["M0,0 L100,0", 50, 0]);
});

it("rounds each bend and puts the label on the longest segment", () => {
  const [path, x, y] = routedPath([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 200 }, { x: 60, y: 200 }], 8);
  expect(path).toBe("M0,0 L12,0 Q20,0 20,8 L20,192 Q20,200 28,200 L60,200");
  expect([x, y]).toEqual([20, 100]);
});

it("keeps short segments from overshooting their corner", () => {
  const [path] = routedPath([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 40 }], 8);
  expect(path).toBe("M0,0 L2,0 Q4,0 4,2 L4,40");
});
