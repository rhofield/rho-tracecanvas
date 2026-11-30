import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NodeChangeset, EdgeChangeset } from "@xyflow/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkflowCanvas } from "./WorkflowCanvas";
import { RecordingCanvas } from "./RecordingCanvas";
import { traceFromCalls } from "./graph/testTrace";
import { buildInvocationTree } from "./graph/invocationTree";
import { projectWorkflow } from "./graph/projection";

const flow = vi.hoisted(() => vi.fn());
vi.mock("@xyflow/react", async (importOriginal) => ({
  ...await importOriginal<typeof import("@xyflow/react")>(),
  Handle: () => null, BaseEdge: () => null, getBezierPath: () => ["M0,0 C20,0 20,10 40,10", 20, 5],
  Position: { Right: "right", Left: "left" }, MarkerType: { ArrowClosed: "arrowclosed" },
  ReactFlow: (props: { nodes: { id: string; data: { label: string } }[] }) => {
    flow(props); return <div>{props.nodes.map(node => <span key={node.id}>{node.data.label}</span>)}</div>;
  },
}));
afterEach(() => { cleanup(); flow.mockClear(); });
const tools = () => [flow.mock.lastCall![0].children].flat().find((child: { props?: object }) => child?.props && "onResetLayout" in child.props);
const lines = traceFromCalls([{ id: "root", fn: "test" }, { id: "a", fn: "validate", parent: "root" }, { id: "b", fn: "respond", parent: "root" }]);
it("adapts projected nodes and next edges and prevents topology edits", async () => {
  const graph = projectWorkflow(buildInvocationTree(lines), "root");
  const click = vi.fn();
  const select = vi.fn();
  render(<WorkflowCanvas graph={graph} recordingId="recording" onNodeClick={click} onNodeSelect={select} />);
  await waitFor(() => expect(flow).toHaveBeenCalled());
  const props = flow.mock.lastCall![0];
  expect(props.nodes.map((node: { id: string }) => node.id)).toEqual(graph.nodes.map(node => node.id));
  expect(props.edges[0]).toMatchObject({ source: graph.edges[0].source, target: graph.edges[0].target, label: "next", type: "execution-order", sourceHandle: "execution-out", targetHandle: "execution-in" });
  expect(props).toMatchObject({ nodesDraggable: true, nodesConnectable: false, edgesReconnectable: false, deleteKeyCode: null });
  expect(props).toMatchObject({ panOnDrag: true, panOnScroll: false, zoomOnScroll: true, zoomOnPinch: true, zoomOnDoubleClick: false });
  expect(props.children).toBeTruthy();
  props.onNodeClick({}, props.nodes[0]);
  expect(click).toHaveBeenCalledWith(graph.nodes[0]);
  props.onSelectionChange({ nodes: [props.nodes[0]], edges: [] });
  expect(select).toHaveBeenLastCalledWith(graph.nodes[0]);
  props.onSelectionChange({ nodes: [], edges: [] });
  expect(select).toHaveBeenLastCalledWith(undefined);
  expect(props.nodes[1].position.x).toBeGreaterThan(props.nodes[0].position.x + 240);
});
it("retains selection and dragged positions, ignores deletion, and resets the layout on request", async () => {
  const graph = projectWorkflow(buildInvocationTree(lines), "root");
  render(<WorkflowCanvas graph={graph} recordingId="recording" />);
  await waitFor(() => expect(flow).toHaveBeenCalled());
  const initial = flow.mock.lastCall![0];
  act(() => {
    initial.onNodesChange(new NodeChangeset([
      { type: "select", id: graph.nodes[0].id, selected: true },
      { type: "position", id: graph.nodes[0].id, position: { x: 999, y: 999 } },
    ]));
    initial.onEdgesChange(new EdgeChangeset([
      { type: "select", id: graph.edges[0].id, selected: true },
      { type: "remove", id: graph.edges[0].id },
    ]));
  });
  expect(flow.mock.lastCall![0].nodes[0].selected).toBe(true);
  expect(flow.mock.lastCall![0].nodes[0].position).toEqual({ x: 999, y: 999 });
  expect(flow.mock.lastCall![0].edges).toHaveLength(initial.edges.length);
  expect(flow.mock.lastCall![0].edges[0].selected).toBe(true);
  expect(tools().props.moved).toBe(true);
  act(() => {
    flow.mock.lastCall![0].onNodesChange(new NodeChangeset([{ type: "select", id: graph.nodes[0].id, selected: false }]));
    flow.mock.lastCall![0].onEdgesChange(new EdgeChangeset([{ type: "select", id: graph.edges[0].id, selected: false }]));
  });
  expect(flow.mock.lastCall![0].nodes[0].selected).toBe(false);
  expect(flow.mock.lastCall![0].edges[0].selected).toBe(false);
  act(() => tools().props.onResetLayout());
  expect(flow.mock.lastCall![0].nodes[0].position).toEqual(initial.nodes[0].position);
  expect(tools().props.moved).toBe(false);
});
it("waits for ELK and places sibling branches on separate rows", async () => {
  const graph = projectWorkflow(buildInvocationTree(traceFromCalls([
    { id: "root", fn: "test" }, { id: "a", fn: "start", parent: "root" },
    { id: "b", fn: "left", parent: "root" }, { id: "c", fn: "right", parent: "root" },
  ])), "root");
  graph.edges[1].source = graph.nodes[0].id;
  render(<WorkflowCanvas graph={graph} recordingId="recording" />);
  expect(screen.getByRole("status").textContent).toContain("Arranging workflow");
  expect(flow).not.toHaveBeenCalled();
  await waitFor(() => expect(flow).toHaveBeenCalled());
  const nodes = flow.mock.lastCall![0].nodes;
  expect(nodes[1].position.y).not.toEqual(nodes[2].position.y);
  expect(nodes[1].position.x).toBeGreaterThan(nodes[0].position.x);
  expect(flow.mock.lastCall![0].fitView).toBe(true);
});
it("imports a recording and retains it when a replacement is invalid", async () => {
  render(<RecordingCanvas />);
  expect(screen.getByText(/record it to see its workflow/)).toBeTruthy();
  const input = screen.getByLabelText(/Import recording/);
  fireEvent.change(input, { target: { files: [{ text: async () => lines.map(line => JSON.stringify(line)).join("\n") }] } });
  expect(await screen.findByText("validate")).toBeTruthy();
  expect(screen.getByText("respond")).toBeTruthy();
  fireEvent.change(input, { target: { files: [{ text: async () => "broken" }] } });
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.getByText("validate")).toBeTruthy();
});
