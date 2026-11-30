import { BaseEdge, getSmoothStepPath, type Edge, type EdgeProps } from "@xyflow/react";
import { routedPath, type Point } from "./routedPath";

export interface RoutedEdgeData extends Record<string, unknown> {
  /** The layout's route in canvas coordinates; without one the edge steps between its handles. */
  route?: Point[];
}
export type RoutedFlowEdge = Edge<RoutedEdgeData, "routed">;

/** Draws an edge along the route the layout chose, so edges keep clear of nodes and of each other. */
export function RoutedEdge(props: EdgeProps<RoutedFlowEdge>) {
  const route = props.data?.route;
  const [path, labelX, labelY] = route ? routedPath(route) : getSmoothStepPath({
    sourceX: props.sourceX, sourceY: props.sourceY, sourcePosition: props.sourcePosition,
    targetX: props.targetX, targetY: props.targetY, targetPosition: props.targetPosition, borderRadius: 8,
  });
  return <BaseEdge id={props.id} path={path} markerEnd={props.markerEnd} style={props.style} interactionWidth={12}
    label={props.label} labelX={labelX} labelY={labelY}
    labelStyle={{ fill: "#d4d4d8", fontSize: 10 }} labelBgStyle={{ fill: "#18181b" }} labelBgPadding={[4, 2]} labelBgBorderRadius={4} />;
}
