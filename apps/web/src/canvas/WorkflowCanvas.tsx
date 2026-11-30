import { useEffect, useMemo, useRef, useState } from "react";
import { ReactFlow, Position, MarkerType, useReactFlow, useViewportStore } from "@xyflow/react";
import { comfortablyInView } from "./viewport/anchor";
import "@xyflow/react/dist/style.css";
import { ExecutionOrderEdge, type ExecutionFlowEdge } from "./edges/ExecutionOrderEdge";
import { FunctionNode, type FunctionFlowNode } from "./nodes/FunctionNode";
import { ViewportTools } from "./ViewportTools";
import type { WorkflowGraph, WorkflowNode } from "./graph/projection";
import type { GraphReplay } from "../replay/mapping";
import { createPositionCache, workflowPositionKey } from "./layout/positions";
import { applyMoves, type MovedNodes } from "./viewport/moves";
import { layoutWorkflow, WORKFLOW_NODE_WIDTH, WORKFLOW_NODE_HEIGHT, type WorkflowPositions } from "./layout/elk";

export interface WorkflowCanvasProps {
  graph: WorkflowGraph;
  recordingId: string;
  /** Replay state mapped onto this graph; positions are unaffected by it. */
  replay?: GraphReplay;
  onNodeClick?: (node: WorkflowNode) => void;
  onNodeSelect?: (node: WorkflowNode | undefined) => void;
  onNodeDoubleClick?: (node: WorkflowNode) => void;
}

const edgeTypes = { "execution-order": ExecutionOrderEdge };
/** Past this many nodes only what is in view is rendered and edge labels are dropped. */
export const LARGE_GRAPH_NODES = 100;
const nodeTypes = { function: FunctionNode };
const NO_MOVES: MovedNodes = new Map();

/** Replay moves through the tree; when the current call drifts out of view, pan to it at the same zoom. */
function FollowCurrent({ at }: { at?: { x: number; y: number } }) {
  const { getViewport, setCenter } = useReactFlow();
  const width = useViewportStore(s => s.width), height = useViewportStore(s => s.height);
  const x = at?.x, y = at?.y;
  useEffect(() => {
    if (x === undefined || y === undefined || !width || !height) return;
    const viewport = getViewport();
    if (comfortablyInView(viewport, { width, height }, { x, y, width: WORKFLOW_NODE_WIDTH, height: WORKFLOW_NODE_HEIGHT })) return;
    void setCenter(x + WORKFLOW_NODE_WIDTH / 2, y + WORKFLOW_NODE_HEIGHT / 2, { zoom: viewport.zoom, duration: 300 });
    // Only a new current call should move the view, not resizing or the user panning.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [x, y]);
  return null;
}

/** Read-only rendering boundary; domain graphs stay independent of React Flow. */
export function WorkflowCanvas({ graph, recordingId, replay, onNodeClick, onNodeSelect, onNodeDoubleClick }: WorkflowCanvasProps) {
  const [positionCache] = useState(() => createPositionCache(layoutWorkflow));
  const layoutKey = workflowPositionKey(recordingId, graph);
  const [layout, setLayout] = useState<{ key: string; positions?: WorkflowPositions; error?: string }>();
  const [selection, setSelection] = useState({ scope: graph.rootInvocationId, nodes: new Set<string>(), edges: new Set<string>() });
  useEffect(() => {
    let active = true;
    void positionCache.getPositions(recordingId, graph).then(
      positions => { if (active) setLayout({ key: layoutKey, positions }); },
      error => { if (active) setLayout({ key: layoutKey, error: error instanceof Error ? error.message : "Layout failed" }); },
    );
    return () => { active = false; };
  }, [graph, recordingId, layoutKey, positionCache]);
  const positions = layout?.key === layoutKey ? layout.positions : undefined;
  // Nodes the user dragged, for this scope only; a new scope starts from its automatic layout.
  const [moves, setMoves] = useState<{ key: string; moved: MovedNodes }>({ key: layoutKey, moved: new Map() });
  const moved = moves.key === layoutKey ? moves.moved : NO_MOVES;
  const large = graph.nodes.length > LARGE_GRAPH_NODES;
  // Reuse unchanged node objects so a replay step re-renders only the nodes whose state moved.
  const previousNodes = useRef(new Map<string, FunctionFlowNode>());
  const nodes = useMemo<FunctionFlowNode[]>(() => {
    const reused = new Map<string, FunctionFlowNode>();
    const result = graph.nodes.map(node => {
      const next: FunctionFlowNode = {
        id: node.id, type: "function", width: WORKFLOW_NODE_WIDTH, height: WORKFLOW_NODE_HEIGHT,
        data: { label: node.label, workflow: node, replay: replay?.nodes.get(node.id), current: replay?.currentNodeId === node.id },
        position: moved.get(node.id) ?? positions?.get(node.id) ?? { x: 0, y: 0 },
        selected: selection.scope === graph.rootInvocationId && selection.nodes.has(node.id),
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
      };
      const before = previousNodes.current.get(node.id);
      const kept = before && sameNode(before, next) ? before : next;
      reused.set(node.id, kept);
      return kept;
    });
    previousNodes.current = reused;
    return result;
  }, [graph, positions, moved, selection, replay]);
  const edges = useMemo<ExecutionFlowEdge[]>(() => graph.edges.map(edge => ({
    id: edge.id, type: "execution-order",
    data: { workflow: edge, traversed: replay?.traversedEdgeIds.has(edge.id), latest: replay?.latestEdgeId === edge.id },
    animated: replay?.latestEdgeId === edge.id, sourceHandle: "execution-out", targetHandle: "execution-in", source: edge.source, target: edge.target,
    label: large || edge.type === "call" ? undefined : "next", markerEnd: { type: MarkerType.ArrowClosed },
    ariaLabel: edge.type === "call" ? `Call: ${edge.source} to ${edge.target}` : `Execution order: ${edge.source} to ${edge.target}`,
    selected: selection.scope === graph.rootInvocationId && selection.edges.has(edge.id),
  })), [graph, selection, replay, large]);
  if (!graph.nodes.length) return <p>No recorded child calls in this scope.</p>;
  if (layout?.key === layoutKey && layout.error) return <p role="alert">Unable to arrange workflow: {layout.error}</p>;
  if (!positions) return <p role="status">Arranging workflow…</p>;
  return <div className="h-full min-h-80 w-full" aria-label="Execution workflow">
    <ReactFlow key={`${recordingId}:${graph.rootInvocationId}`} nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} fitView
      onlyRenderVisibleElements={large} minZoom={large ? 0.05 : 0.5}
      nodesDraggable nodeDragThreshold={4} nodesConnectable={false} edgesReconnectable={false}
      panOnDrag panOnScroll={false} zoomOnScroll zoomOnPinch zoomOnDoubleClick={false}
      onSelectionChange={({ nodes: selected }) => onNodeSelect?.(selected[0]?.data.workflow as WorkflowNode | undefined)}
      onNodesChange={changeset => {
        const changes = [...changeset];
        setMoves(previous => {
          const before = previous.key === layoutKey ? previous.moved : NO_MOVES;
          const after = applyMoves(before, changes);
          return after === before && previous.key === layoutKey ? previous : { key: layoutKey, moved: after };
        });
        setSelection(previous => ({
        scope: graph.rootInvocationId,
        nodes: selectedIds(previous.scope === graph.rootInvocationId ? previous.nodes : new Set(), changes),
        edges: previous.scope === graph.rootInvocationId ? previous.edges : new Set(),
      }));
      }}
      onEdgesChange={changes => setSelection(previous => ({
        scope: graph.rootInvocationId,
        nodes: previous.scope === graph.rootInvocationId ? previous.nodes : new Set(),
        edges: selectedIds(previous.scope === graph.rootInvocationId ? previous.edges : new Set(), changes),
      }))}
      deleteKeyCode={null} onNodeClick={(_, node) => onNodeClick?.(node.data.workflow as WorkflowNode)}
      onNodeDoubleClick={(_, node) => onNodeDoubleClick?.(node.data.workflow as WorkflowNode)}>
      <FollowCurrent at={replay?.currentNodeId ? nodes.find(node => node.id === replay.currentNodeId)?.position : undefined} />
      <ViewportTools moved={moved.size > 0} onResetLayout={() => setMoves({ key: layoutKey, moved: NO_MOVES })} />
    </ReactFlow>
  </div>;
}

/** Accept selection from pointer and keyboard navigation, never edits to recorded topology. */
function selectedIds(previous: Set<string>, changes: Iterable<{ type: string; id: string; selected?: boolean }>) {
  const selected = new Set(previous);
  for (const change of changes) {
    if (change.type === "select") {
      if (change.selected) selected.add(change.id);
      else selected.delete(change.id);
    }
  }
  return selected;
}

function sameReplay(a: FunctionFlowNode["data"]["replay"], b: FunctionFlowNode["data"]["replay"]) {
  return a === b || (a !== undefined && b !== undefined && a.state === b.state && a.exception === b.exception && a.reached === b.reached);
}

function sameNode(a: FunctionFlowNode, b: FunctionFlowNode) {
  return a.data.workflow === b.data.workflow && a.data.current === b.data.current && sameReplay(a.data.replay, b.data.replay)
    && a.selected === b.selected && a.position.x === b.position.x && a.position.y === b.position.y;
}
