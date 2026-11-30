import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { parseRecording } from "../canvas/recording";
import { traceFromCalls } from "../canvas/graph/testTrace";
import { projectWorkflow } from "../canvas/graph/projection";
import { useInspectionStore } from "../stores/inspection";
import { NodeInspector } from "./NodeInspector";

afterEach(() => { cleanup(); useInspectionStore.setState({ recording: undefined, node: undefined, invocationId: undefined }); });

const snap = (id: string, value: number) => ({ kind: "snapshot", snapshot: { id, type: "int", representation: String(value), encoding: "json", value: { type: "int", value }, truncated: false, redacted: false } });

function setup() {
  const lines = traceFromCalls([
    { id: "root", fn: "test" },
    { id: "a", fn: "work", parent: "root" },
    { id: "b", fn: "work", parent: "root", status: "raised" },
    { id: "c", fn: "work", parent: "root" },
  ]) as { invocation?: Record<string, unknown> }[];
  for (const line of lines) if (line.invocation && line.invocation.id !== "root") line.invocation.outputSnapshotId = `out-${String(line.invocation.id)}`;
  const recording = parseRecording([...lines, snap("out-a", 1), snap("out-c", 3)].map(line => JSON.stringify(line)).join("\n"));
  const node = projectWorkflow(recording.tree, "root").nodes.find(n => n.label === "work")!;
  useInspectionStore.getState().setRecording(recording);
  useInspectionStore.getState().select(node);
  render(<QueryClientProvider client={new QueryClient()}><NodeInspector /></QueryClientProvider>);
  return node;
}

it("inspects each repeated invocation individually", async () => {
  const node = setup();
  expect(node.invocationIds).toEqual(["a", "b", "c"]);
  const picker = screen.getByRole("combobox", { name: "Select invocation" }) as HTMLSelectElement;
  expect([...picker.options].map(o => o.text)).toEqual([
    "Call 1 of 3 · returned · unknown", "Call 2 of 3 · raised · unknown", "Call 3 of 3 · returned · unknown",
  ]);
  expect(await screen.findByText("1")).toBeTruthy();
  fireEvent.change(picker, { target: { value: "c" } });
  expect(await screen.findByText("3")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Next invocation" }));
  expect(picker.value).toBe("a");
  fireEvent.click(screen.getByRole("button", { name: "Previous invocation" }));
  fireEvent.click(screen.getByRole("button", { name: "Previous invocation" }));
  expect(picker.value).toBe("b");
  expect(screen.getByRole("region", { name: "Raised exception" })).toBeTruthy();
});

it("resets to the first invocation when another node is selected", () => {
  const node = setup();
  useInspectionStore.getState().selectInvocation("c");
  useInspectionStore.getState().selectInvocation("not-in-node");
  expect(useInspectionStore.getState().invocationId).toBe("c");
  useInspectionStore.getState().select(node);
  expect(useInspectionStore.getState().invocationId).toBe("c"); // re-selecting the same node keeps the choice
  useInspectionStore.getState().select(undefined);
  useInspectionStore.getState().select(node);
  expect(useInspectionStore.getState().invocationId).toBe("a");
});
