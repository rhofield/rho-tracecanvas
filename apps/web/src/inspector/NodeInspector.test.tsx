import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { parseRecording } from "../canvas/recording";
import { traceFromCalls } from "../canvas/graph/testTrace";
import { projectWorkflow } from "../canvas/graph/projection";
import { useInspectionStore } from "../stores/inspection";
import { NodeInspector } from "./NodeInspector";

afterEach(() => { cleanup(); useInspectionStore.setState({ recording: undefined, node: undefined }); });

const snapshot = (id: string, value: unknown) =>
  ({ kind: "snapshot", snapshot: { id, type: "x", representation: "", encoding: "json", value, truncated: false, redacted: false } });

function inspect(extra: unknown[], patch: Record<string, unknown> = {}) {
  const lines = traceFromCalls([{ id: "root", fn: "test" }, { id: "child", fn: "work", parent: "root" }]) as { kind: string; invocation?: Record<string, unknown> }[];
  for (const line of lines) if (line.invocation?.id === "child") Object.assign(line.invocation, patch);
  const recording = parseRecording([...lines, ...extra].map(line => JSON.stringify(line)).join("\n"));
  const node = projectWorkflow(recording.tree, "root").nodes.find(n => n.label === "work")!;
  useInspectionStore.setState({ recording, node });
  render(<QueryClientProvider client={new QueryClient()}><NodeInspector /></QueryClientProvider>);
}

it("prompts for a selection", () => {
  render(<QueryClientProvider client={new QueryClient()}><NodeInspector /></QueryClientProvider>);
  expect(screen.getByText("Select a node to inspect it.")).toBeTruthy();
});

it("loads the selected invocation's arguments and return value", async () => {
  inspect([
    snapshot("in", { type: "arguments", kind: "arguments", fields: { qty: { type: "int", value: 3 } } }),
    snapshot("out", { type: "str", value: "done" }),
  ], { inputSnapshotId: "in", outputSnapshotId: "out" });
  expect(await screen.findByText("3")).toBeTruthy();
  expect(await screen.findByText('"done"')).toBeTruthy();
});

it("explains missing and unreadable values", async () => {
  inspect([{ ...snapshot("in", null), snapshot: { id: "in" } }], { inputSnapshotId: "in" });
  expect((await screen.findByRole("alert")).textContent).toMatch(/invalid snapshot record/);
  expect(screen.getByText("The return value was not captured.")).toBeTruthy();
});

it("shows duration and the arguments a call changed in place", async () => {
  const args = (items: number[]) => ({ type: "arguments", kind: "arguments", fields: {
    items: { type: "list", kind: "sequence", length: items.length, items: items.map(value => ({ type: "int", value })) },
    label: { type: "str", value: "same" },
  } });
  const lines = traceFromCalls([{ id: "root", fn: "test" }, { id: "child", fn: "work", parent: "root" }]) as { kind: string; invocation?: Record<string, unknown>; event?: Record<string, unknown> }[];
  for (const line of lines) {
    if (line.invocation?.id === "child") Object.assign(line.invocation, { inputSnapshotId: "in", startTimeNs: "1000", endTimeNs: "2501000" });
  }
  const exit = { kind: "event", event: { id: "ev:child:return", runId: "run", invocationId: "child", parentInvocationId: "root", symbolId: "sym:work",
    sequence: 99, timestampNs: "2501000", type: "return", metadata: { argumentsAfterSnapshotId: "after" } } };
  const recording = parseRecording([...lines, exit, snapshot("in", args([1])), snapshot("after", args([1, 9]))].map(line => JSON.stringify(line)).join("\n"));
  useInspectionStore.setState({ recording, node: projectWorkflow(recording.tree, "root").nodes.find(n => n.label === "work") });
  render(<QueryClientProvider client={new QueryClient()}><NodeInspector /></QueryClientProvider>);
  expect(screen.getByText("2.50 ms")).toBeTruthy();
  const change = await screen.findByLabelText("items changed");
  expect(change.textContent).toMatch(/At call.*list \(1 item\).*At return.*list \(2 items\)/);
  expect(screen.queryByLabelText("label changed")).toBeNull();
});
