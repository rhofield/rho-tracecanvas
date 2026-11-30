import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { cardPosition, FunctionNode } from "./FunctionNode";
import type { WorkflowNode } from "../graph/projection";
import { SymbolDocsContext } from "../../analysis/SymbolDocs";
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
it("drops the nested affordance when the nested calls are already drawn", () => {
  render(<FunctionNode data={{ workflow: { ...workflow, expanded: true }, label: workflow.label }} />);
  expect(screen.queryByText("Nested calls")).toBeNull();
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
it("says a generator was not traced instead of leaving it running", () => {
  render(<FunctionNode data={{ workflow: { ...workflow, status: "incomplete" }, label: workflow.label, replay: { state: "completed", exception: false, reached: 1 } }} />);
  expect(screen.getByText("Not traced").getAttribute("title")).toMatch(/not traced/);
});
it("flags an exception and the current replay step", () => {
  const { container } = render(<FunctionNode data={{ workflow, label: workflow.label, current: true, replay: { state: "active", exception: true, reached: 1 } }} />);
  expect(screen.getByText("Exception")).toBeTruthy();
  expect(container.firstElementChild!.getAttribute("aria-current")).toBe("step");
});
it("describes the node with static documentation when it is available", () => {
  const docs = { status: "exact" as const, signature: "def calculate_total(items)", docstring: "Add up the order.\n\nLonger detail.", location: "orders/pricing.py:3" };
  render(<SymbolDocsContext.Provider value={id => id === "sym" ? docs : undefined}><FunctionNode data={{ workflow, label: workflow.label }} /></SymbolDocsContext.Provider>);
  const tooltip = screen.getByRole("tooltip");
  expect(tooltip.textContent).toBe("def calculate_total(items)Add up the order.orders/pricing.py:3");
  expect(screen.getByText("calculate_total").closest("[aria-describedby]")!.getAttribute("aria-describedby")).toBe(tooltip.id);
});
it("notes moved and missing definitions in the hover card", () => {
  const { rerender } = render(<SymbolDocsContext.Provider value={() => ({ status: "moved", location: "m.py:9" })}><FunctionNode data={{ workflow, label: workflow.label }} /></SymbolDocsContext.Provider>);
  expect(screen.getByRole("tooltip").textContent).toBe("No docstring.m.py:9 · moved since recording");
  rerender(<SymbolDocsContext.Provider value={() => ({ status: "missing", location: "m.py" })}><FunctionNode data={{ workflow, label: workflow.label }} /></SymbolDocsContext.Provider>);
  expect(screen.getByRole("tooltip").textContent).toBe("No longer defined in the current source.m.py");
});
it("has no hover card without documentation", () => {
  render(<FunctionNode data={{ workflow, label: workflow.label }} />);
  expect(screen.queryByRole("tooltip")).toBeNull();
});
it("shows the visible card on the page while hovered", () => {
  render(<SymbolDocsContext.Provider value={() => ({ status: "exact", signature: "def f()", location: "m.py:1" })}><FunctionNode data={{ workflow, label: workflow.label }} /></SymbolDocsContext.Provider>);
  expect(document.body.querySelector(".function-node__docs")).toBeNull();
  fireEvent.mouseEnter(screen.getByText("calculate_total").closest(".function-node")!);
  const card = document.body.querySelector<HTMLElement>(".function-node__docs")!;
  expect(card.parentElement).toBe(document.body);
  expect(card.textContent).toBe("def f()No docstring.m.py:1");
  fireEvent.mouseLeave(screen.getByText("calculate_total").closest(".function-node")!);
  expect(document.body.querySelector(".function-node__docs")).toBeNull();
});
it("places the card inside the window", () => {
  const rect = (left: number, top: number) => ({ left, top, bottom: top + 96, right: left + 240 }) as DOMRect;
  expect(cardPosition(rect(100, 100), { width: 1000, height: 800 })).toEqual({ left: 100, top: 204 });
  expect(cardPosition(rect(900, 100), { width: 1000, height: 800 })).toEqual({ left: 672, top: 204 });
  expect(cardPosition(rect(100, 700), { width: 1000, height: 800 })).toEqual({ left: 100, bottom: 108 });
});
it("shows the card when keyboard focus reaches the node wrapper", () => {
  const wrapper = document.createElement("div");
  wrapper.className = "react-flow__node";
  wrapper.tabIndex = 0;
  document.body.appendChild(wrapper);
  render(<SymbolDocsContext.Provider value={() => ({ status: "exact", location: "m.py:1" })}><FunctionNode data={{ workflow, label: workflow.label }} /></SymbolDocsContext.Provider>, { container: wrapper });
  wrapper.matches = (selector: string) => selector === ":focus-visible";
  fireEvent.focus(wrapper);
  expect(document.body.querySelector(".function-node__docs")).not.toBeNull();
  fireEvent.blur(wrapper);
  expect(document.body.querySelector(".function-node__docs")).toBeNull();
  wrapper.remove();
});
