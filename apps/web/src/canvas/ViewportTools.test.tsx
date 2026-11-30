import { cleanup, render, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ViewportTools } from "./ViewportTools";

afterEach(cleanup);

it("offers accessible zoom and fit controls without a switch that enables graph editing", () => {
  render(<ReactFlowProvider><ViewportTools /></ReactFlowProvider>);
  expect(screen.getByRole("button", { name: "Zoom In" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Zoom Out" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Fit View" })).toBeTruthy();
  expect(screen.getAllByRole("button")).toHaveLength(3);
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
