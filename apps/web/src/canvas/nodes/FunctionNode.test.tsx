import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FunctionNode } from "./FunctionNode";
import type { WorkflowNode } from "../graph/projection";
vi.mock("@xyflow/react", () => ({ Handle: ({ id }: { id: string }) => <span data-testid={id} />, Position: { Left: "left", Right: "right" } }));
afterEach(cleanup);
const workflow: WorkflowNode = { id: "work", symbolId: "sym", label: "calculate_total", invocationIds: ["a","b"], count: 2, status: "returned", hasChildren: true, eventIds: [] };
it("shows function, grouped calls, accessible status, nested affordance and ports", () => {
  render(<FunctionNode data={{ workflow, label: workflow.label }} selected />);
  expect(screen.getByText("calculate_total")).toBeTruthy();
  expect(screen.getByText("2 calls")).toBeTruthy();
  expect(screen.getByText("Returned")).toBeTruthy();
  expect(screen.getByText("Nested calls")).toBeTruthy();
  expect(screen.getByTestId("execution-in")).toBeTruthy();
  expect(screen.getByTestId("execution-out")).toBeTruthy();
});
it.each(["running", "raised", "incomplete"] as const)("communicates %s without relying on colour", status => {
  render(<FunctionNode data={{ workflow: { ...workflow, count: 1, status, hasChildren: false }, label: workflow.label }} />);
  expect(screen.getByText(status[0].toUpperCase() + status.slice(1))).toBeTruthy();
  expect(screen.getByText("1 call")).toBeTruthy();
  expect(screen.queryByText("Nested calls")).toBeNull();
});
it.each([
  ["pending", "Not reached"], ["active", "Running"], ["completed", "Completed"], ["failed", "Failed"],
] as const)("shows replay state %s as text and class", (state, label) => {
  const { container } = render(<FunctionNode data={{ workflow, label: workflow.label, replay: { state, exception: false, reached: 1 } }} />);
  expect(screen.getByText(label)).toBeTruthy();
  expect(screen.queryByText("Returned")).toBeNull();
  expect(screen.getByText("1/2 calls")).toBeTruthy();
  expect(container.firstElementChild!.className).toContain(`function-node--replay-${state}`);
});
it("flags an exception and the current replay step", () => {
  const { container } = render(<FunctionNode data={{ workflow, label: workflow.label, current: true, replay: { state: "active", exception: true, reached: 1 } }} />);
  expect(screen.getByText("Exception")).toBeTruthy();
  expect(container.firstElementChild!.getAttribute("aria-current")).toBe("step");
});
