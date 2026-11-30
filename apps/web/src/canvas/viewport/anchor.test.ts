import { expect, it } from "vitest";
import { keepAnchored } from "./anchor";

it("keeps a moved node at the same screen position and zoom", () => {
  const viewport = { x: 40, y: -10, zoom: 0.5 };
  const before = { x: 300, y: 120 }, after = { x: 380, y: 60 };
  const next = keepAnchored(viewport, before, after);
  expect(next.zoom).toBe(0.5);
  const screen = (p: { x: number; y: number }, v: typeof viewport) => ({ x: p.x * v.zoom + v.x, y: p.y * v.zoom + v.y });
  expect(screen(after, next)).toEqual(screen(before, viewport));
});

it("leaves the viewport alone when the node did not move", () => {
  const viewport = { x: 1, y: 2, zoom: 3 };
  expect(keepAnchored(viewport, { x: 5, y: 5 }, { x: 5, y: 5 })).toEqual(viewport);
});
