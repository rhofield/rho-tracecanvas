import { cleanup, render, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ViewportTools } from "./ViewportTools";

afterEach(cleanup);

it("offers accessible zoom, fit and fullscreen controls without a switch that enables graph editing", () => {
  render(<ReactFlowProvider><ViewportTools /></ReactFlowProvider>);
  expect(screen.getByRole("button", { name: "Zoom In" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Zoom Out" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Fit View" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Fullscreen" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Hide minimap" })).toBeTruthy();
  expect(screen.getAllByRole("button")).toHaveLength(5);
  expect(screen.getByLabelText("Workflow overview")).toBeTruthy();
});

it("offers a reset-layout control that is disabled until a node has moved", () => {
  const reset = vi.fn();
  const { rerender } = render(<ReactFlowProvider><ViewportTools onResetLayout={reset} /></ReactFlowProvider>);
  const button = screen.getByRole("button", { name: "Reset layout" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  rerender(<ReactFlowProvider><ViewportTools moved onResetLayout={reset} /></ReactFlowProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Reset layout" }));
  expect(reset).toHaveBeenCalledOnce();
});

it("fills the window with the canvas's view panel, asks for browser fullscreen, and leaves on Escape", async () => {
  const request = vi.fn(() => Promise.reject(new Error("not allowed here")));
  render(<div data-canvas-fullscreen data-testid="panel"><ReactFlowProvider><ViewportTools /></ReactFlowProvider></div>);
  const panel = screen.getByTestId("panel") as HTMLElement & { requestFullscreen: typeof request };
  panel.requestFullscreen = request;
  fireEvent.click(screen.getByRole("button", { name: "Fullscreen" }));
  // Even when the browser refuses real fullscreen, the panel still covers the window.
  expect(request).toHaveBeenCalledOnce();
  expect(panel.hasAttribute("data-canvas-expanded")).toBe(true);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(await screen.findByRole("button", { name: "Fullscreen" })).toBeTruthy();
  expect(panel.hasAttribute("data-canvas-expanded")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Fullscreen" }));
  fireEvent.click(await screen.findByRole("button", { name: "Exit fullscreen" }));
  expect(panel.hasAttribute("data-canvas-expanded")).toBe(false);
});

it("hides and shows the minimap, remembering the choice for every canvas", async () => {
  render(<ReactFlowProvider><ViewportTools /></ReactFlowProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Hide minimap" }));
  expect(screen.queryByLabelText("Workflow overview")).toBeNull();
  cleanup();
  render(<ReactFlowProvider><ViewportTools /></ReactFlowProvider>);
  expect(screen.queryByLabelText("Workflow overview")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show minimap" }));
  expect(screen.getByLabelText("Workflow overview")).toBeTruthy();
});
