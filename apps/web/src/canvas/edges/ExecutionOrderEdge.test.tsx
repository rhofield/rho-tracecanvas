import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ExecutionOrderEdge } from "./ExecutionOrderEdge";
const bezier = vi.hoisted(() => vi.fn(() => ["M0,0 C30,0 30,20 60,20", 30, 10]));
const step = vi.hoisted(() => vi.fn(() => ["M0,0 L30,0 L30,20 L60,20", 30, 10]));
const edge = vi.hoisted(() => vi.fn());
vi.mock("@xyflow/react", () => ({ getBezierPath: bezier, getSmoothStepPath: step, BaseEdge: (props: { label: string }) => { edge(props); return <text>{props.label}</text>; } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
it("renders a directional Bezier connection with repeated execution count", () => {
  const props = { id: "a-b", source: "a", target: "b", sourceX: 0, sourceY: 0, targetX: 60, targetY: 20, sourcePosition: "right", targetPosition: "left", markerEnd: "url(#arrow)", data: { workflow: { id: "a-b", type: "next", source: "a", target: "b", count: 3, eventIds: [] } } } as Parameters<typeof ExecutionOrderEdge>[0];
  render(<svg><ExecutionOrderEdge {...props} /></svg>);
  expect(bezier).toHaveBeenCalledWith(expect.objectContaining({ sourceX: 0, targetX: 60, curvature: 0.35 }));
  expect(edge).toHaveBeenCalledWith(expect.objectContaining({ path: "M0,0 C30,0 30,20 60,20", markerEnd: "url(#arrow)", interactionWidth: 20 }));
  expect(screen.getByText("next ×3")).toBeTruthy();
});
it("steps call-tree edges so siblings share a trunk instead of stacked curves", () => {
  const props = { id: "a-b", source: "a", target: "b", sourceX: 0, sourceY: 0, targetX: 60, targetY: 20, sourcePosition: "right", targetPosition: "left", data: { workflow: { id: "a-b", type: "call", source: "a", target: "b", count: 1, eventIds: [] } } } as Parameters<typeof ExecutionOrderEdge>[0];
  render(<svg><ExecutionOrderEdge {...props} /></svg>);
  expect(step).toHaveBeenCalledWith(expect.objectContaining({ sourceX: 0, targetX: 60 }));
  expect(bezier).not.toHaveBeenCalled();
  expect(edge).toHaveBeenCalledWith(expect.objectContaining({ path: "M0,0 L30,0 L30,20 L60,20" }));
});
it.each([
  [{}, "#71717a", 1.5], [{ traversed: true }, "#a5b4fc", 2], [{ traversed: true, latest: true }, "#60a5fa", 2.5],
])("highlights replay traversal %o", (replay, stroke, strokeWidth) => {
  const props = { id: "a-b", source: "a", target: "b", sourceX: 0, sourceY: 0, targetX: 60, targetY: 20, sourcePosition: "right", targetPosition: "left", data: { ...replay, workflow: { id: "a-b", type: "next", source: "a", target: "b", count: 1, eventIds: [] } } } as Parameters<typeof ExecutionOrderEdge>[0];
  render(<svg><ExecutionOrderEdge {...props} /></svg>);
  expect(edge).toHaveBeenCalledWith(expect.objectContaining({ style: expect.objectContaining({ stroke, strokeWidth }) }));
});
