import { BaseEdge, type Edge, type EdgeProps } from "@xyflow/react";
import { executionPath } from "./executionPath";
import type { WorkflowEdge } from "../graph/projection";

export type ExecutionFlowEdge = Edge<{ workflow: WorkflowEdge }, "execution-order">;

/** A recorded next transition, never an inferred data dependency. */
export function ExecutionOrderEdge(props: EdgeProps<ExecutionFlowEdge>) {
  const [path, labelX, labelY] = executionPath({
    sourceX: props.sourceX, sourceY: props.sourceY, sourcePosition: props.sourcePosition,
    targetX: props.targetX, targetY: props.targetY, targetPosition: props.targetPosition,
  });
  const count = props.data?.workflow.count ?? 1;
  return <BaseEdge id={props.id} path={path} markerEnd={props.markerEnd}
    label={count > 1 ? `next ×${count}` : "next"} labelX={labelX} labelY={labelY}
    interactionWidth={20} style={{ stroke: props.selected ? "#93c5fd" : "#71717a", strokeWidth: props.selected ? 2.5 : 1.5 }}
    labelStyle={{ fill: "#d4d4d8", fontSize: 10 }} labelBgStyle={{ fill: "#18181b" }} labelBgPadding={[6, 3]} labelBgBorderRadius={4} />;
}
