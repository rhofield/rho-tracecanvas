import { useEffect } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkflowCanvas } from "./WorkflowCanvas";
import type { FunctionFlowNode } from "./nodes/FunctionNode";
import type { WorkflowGraph } from "./graph/projection";
import { layoutWorkflow } from "./layout/elk";

const flow = vi.hoisted(() => ({ render: vi.fn(), mount: vi.fn(), unmount: vi.fn() }));
vi.mock("./layout/elk", () => ({
  WORKFLOW_NODE_WIDTH: 240, WORKFLOW_NODE_HEIGHT: 96, layoutWorkflow: vi.fn(),
}));
vi.mock("@xyflow/react", async (importOriginal) => ({
  ...await importOriginal<typeof import("@xyflow/react")>(),
  ReactFlow: (props: { nodes: FunctionFlowNode[] }) => {
    useEffect(() => { flow.mount(); return () => { flow.unmount(); }; }, []);
    flow.render(props);
    return <div data-testid="flow">{props.nodes.map(node => <span key={node.id}>{node.data.workflow.status}</span>)}</div>;
  },
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const graph = (): WorkflowGraph => ({ rootInvocationId: "root", nodes: [
  { id: "a", symbolId: "a", label: "a", invocationIds: ["a"], count: 1, status: "returned", hasChildren: false, eventIds: ["call"] },
], edges: [] });
const positions = (x = 12) => new Map([["a", { x, y: 34 }]]);

it("keeps positions and the mounted viewport through replay metadata and cursor rerenders", async () => {
  vi.mocked(layoutWorkflow).mockResolvedValue(positions());
  const initial = graph();
  const view = render(<div data-cursor={0}><WorkflowCanvas recordingId="run" graph={initial} /></div>);
  await screen.findByTestId("flow");
  const mounted = screen.getByTestId("flow");
  const before = flow.render.mock.lastCall![0].nodes[0].position;
  for (const cursor of [1, 2, 0]) {
    const replay = graph();
    replay.nodes[0] = { ...replay.nodes[0], status: cursor === 0 ? "returned" : "running", eventIds: [`event:${cursor}`], count: cursor + 1 };
    view.rerender(<div data-cursor={cursor}><WorkflowCanvas recordingId="run" graph={replay} /></div>);
    expect(screen.getByTestId("flow")).toBe(mounted);
    expect(screen.queryByRole("status")).toBeNull();
    expect(flow.render.mock.lastCall![0].nodes[0].position).toBe(before);
    expect(flow.render.mock.lastCall![0].nodes[0].data.workflow).toBe(replay.nodes[0]);
    await act(async () => {});
  }
  expect(layoutWorkflow).toHaveBeenCalledTimes(1);
  expect(flow.mount).toHaveBeenCalledTimes(1);
  expect(flow.unmount).not.toHaveBeenCalled();
});

it("lays out changed topology and a fresh recording independently", async () => {
  vi.mocked(layoutWorkflow).mockResolvedValue(positions());
  const view = render(<WorkflowCanvas recordingId="run" graph={graph()} />);
  await screen.findByTestId("flow");
  const changed = graph();
  changed.nodes.push({ ...changed.nodes[0], id: "b" });
  vi.mocked(layoutWorkflow).mockResolvedValue(new Map([...positions(80), ["b", { x: 400, y: 34 }]]));
  view.rerender(<WorkflowCanvas recordingId="run" graph={changed} />);
  await waitFor(() => expect(flow.render.mock.lastCall![0].nodes).toHaveLength(2));
  expect(flow.render.mock.lastCall![0].nodes[0].position.x).toBe(80);
  view.rerender(<WorkflowCanvas recordingId="fresh-import" graph={changed} />);
  await screen.findByTestId("flow");
  expect(layoutWorkflow).toHaveBeenCalledTimes(3);
});

it.each(["success", "failure"])("ignores a stale layout %s after switching scope", async result => {
  let resolveOld!: (value: ReturnType<typeof positions>) => void;
  let rejectOld!: (reason: Error) => void;
  vi.mocked(layoutWorkflow).mockImplementationOnce(() => new Promise((resolve, reject) => { resolveOld = resolve; rejectOld = reject; })).mockResolvedValue(positions(80));
  const view = render(<WorkflowCanvas recordingId="run" graph={graph()} />);
  view.rerender(<WorkflowCanvas recordingId="run" graph={{ ...graph(), rootInvocationId: "new-scope" }} />);
  await screen.findByTestId("flow");
  await act(async () => { if (result === "success") resolveOld(positions(999)); else rejectOld(new Error("old failure")); });
  expect(flow.render.mock.lastCall![0].nodes[0].position.x).toBe(80);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
});

it("passes replay node state to nodes without re-laying out", async () => {
  vi.mocked(layoutWorkflow).mockResolvedValue(positions());
  const view = render(<WorkflowCanvas recordingId="run" graph={graph()} />);
  await screen.findByTestId("flow");
  const g = graph();
  view.rerender(<WorkflowCanvas recordingId="run" graph={g} replay={{ nodes: new Map([["a", { state: "active", exception: false, reached: 1 }]]), traversedEdgeIds: new Set(), currentNodeId: "a" }} />);
  const node = flow.render.mock.lastCall![0].nodes[0];
  expect(node.data.replay).toEqual({ state: "active", exception: false, reached: 1 });
  expect(node.data.current).toBe(true);
  expect(layoutWorkflow).toHaveBeenCalledTimes(1);
});

it("marks traversed edges and animates only the latest transition", async () => {
  vi.mocked(layoutWorkflow).mockResolvedValue(new Map([["a", { x: 0, y: 0 }], ["b", { x: 300, y: 0 }], ["c", { x: 600, y: 0 }]]));
  const g = graph();
  g.nodes.push({ ...g.nodes[0], id: "b" }, { ...g.nodes[0], id: "c" });
  g.edges.push({ id: "a->b", type: "next", source: "a", target: "b", count: 1, eventIds: ["e1"] }, { id: "b->c", type: "next", source: "b", target: "c", count: 1, eventIds: ["e2"] });
  render(<WorkflowCanvas recordingId="run" graph={g} replay={{ nodes: new Map(), traversedEdgeIds: new Set(["a->b", "b->c"]), latestEdgeId: "b->c" }} />);
  await screen.findByTestId("flow");
  const edges = (flow.render.mock.lastCall![0] as unknown as { edges: { id: string; animated: boolean; data: { traversed: boolean; latest: boolean } }[] }).edges;
  expect(edges.map(e => [e.id, e.animated, e.data.traversed, e.data.latest])).toEqual([["a->b", false, true, false], ["b->c", true, true, true]]);
});
