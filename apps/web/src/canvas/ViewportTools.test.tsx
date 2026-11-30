import { cleanup, render, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { afterEach, expect, it } from "vitest";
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
