import { BaseEdge, getSmoothStepPath, type Edge, type EdgeProps } from "@xyflow/react";
import { executionPath } from "./executionPath";
import type { WorkflowEdge } from "../graph/projection";

export interface ExecutionEdgeData extends Record<string, unknown> {
  workflow: WorkflowEdge;
  /** Replay has moved along this transition at least once. */
  traversed?: boolean;
  /** This is the most recent transition; React Flow animates it. */
  latest?: boolean;
}
export type ExecutionFlowEdge = Edge<ExecutionEdgeData, "execution-order">;

/** A recorded next transition or call, never an inferred data dependency. */
export function ExecutionOrderEdge(props: EdgeProps<ExecutionFlowEdge>) {
  const ends = {
    sourceX: props.sourceX, sourceY: props.sourceY, sourcePosition: props.sourcePosition,
    targetX: props.targetX, targetY: props.targetY, targetPosition: props.targetPosition,
  };
  // Call-tree children sit one column to the right, so stepped edges share a trunk between
  // the columns instead of fanning out as stacked curves.
  const [path, labelX, labelY] = props.data?.workflow.type === "call"
    ? getSmoothStepPath({ ...ends, borderRadius: 8 })
    : executionPath(ends);
  const count = props.data?.workflow.count ?? 1;
  const stroke = props.selected ? "#93c5fd" : props.data?.latest ? "#60a5fa" : props.data?.traversed ? "#a5b4fc" : "#71717a";
  const width = props.selected || props.data?.latest ? 2.5 : props.data?.traversed ? 2 : 1.5;
  return <BaseEdge id={props.id} path={path} markerEnd={props.markerEnd}
    label={props.data?.workflow.type === "call" ? (count > 1 ? `×${count}` : undefined) : count > 1 ? `next ×${count}` : "next"} labelX={labelX} labelY={labelY}
    interactionWidth={20} style={{ stroke, strokeWidth: width, transition: "stroke 200ms, stroke-width 200ms" }}
    labelStyle={{ fill: "#d4d4d8", fontSize: 10 }} labelBgStyle={{ fill: "#18181b" }} labelBgPadding={[6, 3]} labelBgBorderRadius={4} />;
}
