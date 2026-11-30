import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Handle, Position, type Node } from "@xyflow/react";
import type { WorkflowNode } from "../graph/projection";
import type { NodeReplayState } from "../../replay/mapping";
import { docSummary, useSymbolDocs } from "../../analysis/SymbolDocs";
import "./function-node.css";

export interface FunctionNodeData extends Record<string, unknown> {
  label: string;
  workflow: WorkflowNode;
  /** Execution state at the replay cursor; absent when not replaying. */
  replay?: NodeReplayState;
  /** True when the latest replayed event happened in this node. */
  current?: boolean;
}
export type FunctionFlowNode = Node<FunctionNodeData, "function">;
const statuses = { returned: "Returned", raised: "Raised", running: "Running", incomplete: "Incomplete" };
const replayStates = { pending: "Not reached", active: "Running", completed: "Completed", failed: "Failed" };

export function FunctionNode({ data, selected }: { data: FunctionFlowNode["data"]; selected?: boolean }) {
  const node = data.workflow;
  const replay = data.replay;
  const classes = ["function-node", `function-node--${node.status}`];
  if (replay) classes.push(`function-node--replay-${replay.state}`);
  if (replay?.exception) classes.push("function-node--exception");
  if (data.current) classes.push("function-node--current");
  if (selected) classes.push("function-node--selected");
  const docs = useSymbolDocs(node.symbolId);
  const summary = docSummary(docs?.docstring);
  const docsId = `docs-${node.id}`;
  // The visible card is portalled to the page so canvas zoom, clipping and the minimap never hide it.
  const [anchor, setAnchor] = useState<DOMRect>();
  const ref = useRef<HTMLDivElement>(null);
  // React Flow focuses its node wrapper, not this element: follow keyboard focus there too.
  useEffect(() => {
    const wrapper = ref.current?.closest<HTMLElement>(".react-flow__node");
    if (!docs || !wrapper) return;
    const show = () => { if (wrapper.matches(":focus-visible")) setAnchor(ref.current!.getBoundingClientRect()); };
    const hide = () => setAnchor(undefined);
    wrapper.addEventListener("focus", show);
    wrapper.addEventListener("blur", hide);
    return () => { wrapper.removeEventListener("focus", show); wrapper.removeEventListener("blur", hide); };
  }, [docs]);
  const card = docs && <>
    {docs.signature && <code className="function-node__signature">{docs.signature}</code>}
    {docs.status === "missing"
      ? <p>No longer defined in the current source.</p>
      : <p className={summary ? undefined : "function-node__muted"}>{summary ?? "No docstring."}</p>}
    <p className="function-node__muted">{docs.location}{docs.status === "moved" ? " · moved since recording" : ""}</p>
  </>;
  return <div ref={ref} className={classes.join(" ")} aria-current={data.current ? "step" : undefined} aria-describedby={docs ? docsId : undefined}
    onMouseEnter={docs ? event => setAnchor(event.currentTarget.getBoundingClientRect()) : undefined}
    onMouseLeave={() => setAnchor(undefined)}>
    <Handle id="execution-in" type="target" position={Position.Left} isConnectable={false} />
    <div className="function-node__heading">
      <span className="function-node__icon" aria-hidden="true">ƒ</span>
      <strong title={node.label}>{node.label}</strong>
    </div>
    <div className="function-node__metadata">
      {/* Completed on replay but recorded as incomplete: a generator or coroutine the recorder does not trace inside. */}
      {replay?.state === "completed" && node.status === "incomplete"
        ? <span className="function-node__status" title="Generators and coroutines are recorded when they start, but the calls inside them are not traced.">Not traced</span>
        : <span className="function-node__status">{replay ? replayStates[replay.state] : statuses[node.status]}</span>}
      {replay?.exception && replay.state !== "failed" && <span className="function-node__exception">Exception</span>}
      <span>{replay && node.count > 1 ? `${replay.reached}/` : ""}{node.count} {node.count === 1 ? "call" : "calls"}</span>
    </div>
    {node.hasChildren && !node.expanded && <span className="function-node__nested" title="Double-click to explore nested calls">Nested calls <span aria-hidden="true">↳</span></span>}
    {docs && <div id={docsId} role="tooltip" className="function-node__description">{card}</div>}
    {anchor && card && createPortal(<div aria-hidden="true" className="function-node__docs" style={cardPosition(anchor)}>{card}</div>, document.body)}
    <Handle id="execution-out" type="source" position={Position.Right} isConnectable={false} />
  </div>;
}

const CARD_WIDTH = 320;

/** Below the node, kept inside the window horizontally; above it when there is no room below. */
export function cardPosition(rect: DOMRect, viewport = { width: window.innerWidth, height: window.innerHeight }): React.CSSProperties {
  const left = Math.max(8, Math.min(rect.left, viewport.width - CARD_WIDTH - 8));
  const below = viewport.height - rect.bottom > 160;
  return below ? { left, top: rect.bottom + 8 } : { left, bottom: viewport.height - rect.top + 8 };
}
