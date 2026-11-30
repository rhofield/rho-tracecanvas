import { describe, expect, it } from "vitest";
import { comfortablyInView, keepAnchored } from "./anchor";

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

describe("comfortablyInView", () => {
  const size = { width: 800, height: 600 };
  const node = { x: 100, y: 100, width: 240, height: 96 };
  it("accepts a node well inside the canvas", () => {
    expect(comfortablyInView({ x: 0, y: 0, zoom: 1 }, size, node)).toBe(true);
  });
  it("rejects a node off screen or hugging an edge", () => {
    expect(comfortablyInView({ x: 600, y: 0, zoom: 1 }, size, node)).toBe(false);
    expect(comfortablyInView({ x: -80, y: 0, zoom: 1 }, size, node)).toBe(false);
    expect(comfortablyInView({ x: 0, y: 0, zoom: 2 }, size, { ...node, x: 200 })).toBe(false);
  });
});
