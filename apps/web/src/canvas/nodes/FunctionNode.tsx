import { Handle, Position, type Node } from "@xyflow/react";
import type { WorkflowNode } from "../graph/projection";
import "./function-node.css";

export type FunctionFlowNode = Node<{ label: string; workflow: WorkflowNode }, "function">;
const statuses = { returned: "Returned", raised: "Raised", running: "Running", incomplete: "Incomplete" };

export function FunctionNode({ data, selected }: { data: FunctionFlowNode["data"]; selected?: boolean }) {
  const node = data.workflow;
  return <div className={`function-node function-node--${node.status}${selected ? " function-node--selected" : ""}`}>
    <Handle id="execution-in" type="target" position={Position.Left} isConnectable={false} />
    <div className="function-node__heading">
      <span className="function-node__icon" aria-hidden="true">ƒ</span>
      <strong title={node.label}>{node.label}</strong>
    </div>
    <div className="function-node__metadata">
      <span className="function-node__status">{statuses[node.status]}</span>
      <span>{node.count} {node.count === 1 ? "call" : "calls"}</span>
    </div>
    {node.hasChildren && <span className="function-node__nested" title="Double-click to explore nested calls">Nested calls <span aria-hidden="true">↳</span></span>}
    <Handle id="execution-out" type="source" position={Position.Right} isConnectable={false} />
  </div>;
}
