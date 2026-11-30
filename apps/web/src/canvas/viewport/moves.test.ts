import { expect, it } from "vitest";
import { applyMoves } from "./moves";

it("records dragged positions and ignores other changes", () => {
  const moved = new Map([["a", { x: 1, y: 1 }]]);
  const next = applyMoves(moved, [
    { type: "position", id: "b", position: { x: 10, y: 20 }, dragging: true },
    { type: "select", id: "a", selected: true },
    { type: "position", id: "c", dragging: false },
  ]);
  expect([...next]).toEqual([["a", { x: 1, y: 1 }], ["b", { x: 10, y: 20 }]]);
  expect(moved.has("b")).toBe(false);
});

it("keeps the same map when nothing moved so renders can be skipped", () => {
  const moved = new Map();
  expect(applyMoves(moved, [{ type: "select", id: "a", selected: false }])).toBe(moved);
});
