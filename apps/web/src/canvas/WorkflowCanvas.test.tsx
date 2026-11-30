import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkflowCanvas } from "./WorkflowCanvas";
import { RecordingCanvas } from "./RecordingCanvas";
import { traceFromCalls } from "./graph/testTrace";
import { buildInvocationTree } from "./graph/invocationTree";
import { projectWorkflow } from "./graph/projection";

const flow = vi.hoisted(() => vi.fn());
vi.mock("@xyflow/react", () => ({
  Handle: () => null, BaseEdge: () => null, getBezierPath: () => ["M0,0 C20,0 20,10 40,10", 20, 5],
  Position: { Right: "right", Left: "left" }, MarkerType: { ArrowClosed: "arrowclosed" },
  ReactFlow: (props: { nodes: { id: string; data: { label: string } }[] }) => {
    flow(props); return <div>{props.nodes.map(node => <span key={node.id}>{node.data.label}</span>)}</div>;
  },
}));
afterEach(() => { cleanup(); flow.mockClear(); });
const lines = traceFromCalls([{ id: "root", fn: "test" }, { id: "a", fn: "validate", parent: "root" }, { id: "b", fn: "respond", parent: "root" }]);
it("adapts projected nodes and next edges and prevents graph editing", () => {
  const graph = projectWorkflow(buildInvocationTree(lines), "root");
  const click = vi.fn();
  render(<WorkflowCanvas graph={graph} onNodeClick={click} />);
  const props = flow.mock.lastCall![0];
  expect(props.nodes.map((node: { id: string }) => node.id)).toEqual(graph.nodes.map(node => node.id));
  expect(props.edges[0]).toMatchObject({ source: graph.edges[0].source, target: graph.edges[0].target, label: "next", type: "execution-order", sourceHandle: "execution-out", targetHandle: "execution-in" });
  expect(props).toMatchObject({ nodesDraggable: false, nodesConnectable: false, edgesReconnectable: false, deleteKeyCode: null });
  props.onNodeClick({}, props.nodes[0]);
  expect(click).toHaveBeenCalledWith(graph.nodes[0]);
});
it("imports a recording and retains it when a replacement is invalid", async () => {
  render(<RecordingCanvas />);
  expect(screen.getByText(/Record a test/)).toBeTruthy();
  const input = screen.getByLabelText(/Import recording/);
  fireEvent.change(input, { target: { files: [{ text: async () => lines.map(line => JSON.stringify(line)).join("\n") }] } });
  expect(await screen.findByText("validate")).toBeTruthy();
  expect(screen.getByText("respond")).toBeTruthy();
  fireEvent.change(input, { target: { files: [{ text: async () => "broken" }] } });
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.getByText("validate")).toBeTruthy();
});
