import { useMemo } from "react";
import { ReactFlow, Position, MarkerType } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ExecutionOrderEdge, type ExecutionFlowEdge } from "./edges/ExecutionOrderEdge";
import { FunctionNode, type FunctionFlowNode } from "./nodes/FunctionNode";
import type { WorkflowGraph, WorkflowNode } from "./graph/projection";

export interface WorkflowCanvasProps {
  graph: WorkflowGraph;
  onNodeClick?: (node: WorkflowNode) => void;
  onNodeDoubleClick?: (node: WorkflowNode) => void;
}

const edgeTypes = { "execution-order": ExecutionOrderEdge };
const nodeTypes = { function: FunctionNode };

/** Read-only rendering boundary; domain graphs stay independent of React Flow. */
export function WorkflowCanvas({ graph, onNodeClick, onNodeDoubleClick }: WorkflowCanvasProps) {
  const nodes = useMemo<FunctionFlowNode[]>(() => graph.nodes.map((node, index) => ({
    id: node.id, type: "function", width: 240, height: 96,
    data: { label: node.label, workflow: node },
    position: { x: index * 320, y: 0 },
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
  })), [graph]);
  const edges = useMemo<ExecutionFlowEdge[]>(() => graph.edges.map(edge => ({
    id: edge.id, type: "execution-order", data: { workflow: edge }, sourceHandle: "execution-out", targetHandle: "execution-in", source: edge.source, target: edge.target,
    label: "next", markerEnd: { type: MarkerType.ArrowClosed },
    ariaLabel: `Execution order: ${edge.source} to ${edge.target}`,
  })), [graph]);
  if (!graph.nodes.length) return <p>No recorded child calls in this scope.</p>;
  return <div className="h-full min-h-80 w-full" aria-label="Execution workflow">
    <ReactFlow key={graph.rootInvocationId} nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} fitView
      nodesDraggable={false} nodesConnectable={false} edgesReconnectable={false}
      deleteKeyCode={null} onNodeClick={(_, node) => onNodeClick?.(node.data.workflow as WorkflowNode)}
      onNodeDoubleClick={(_, node) => onNodeDoubleClick?.(node.data.workflow as WorkflowNode)} />
  </div>;
}
