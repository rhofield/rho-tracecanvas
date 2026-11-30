import { useEffect, useMemo, useRef, useState } from "react";
import { parseRecording, type Recording } from "./recording";
import { projectCallTree, type WorkflowNode } from "./graph/projection";
import { openInvocation } from "./graph/navigation";
import { pathToRoot } from "./graph/invocationTree";
import { ScopeNavigation } from "./ScopeNavigation";
import { WorkflowCanvas } from "./WorkflowCanvas";
import { ReplayPanel } from "../replay/ReplayPanel";
import { useInspectionStore } from "../stores/inspection";
import { useRunView } from "../stores/runs";
import { fetchTrace } from "../api/runs";

/** Shows the run opened from the explorer, or a trace.jsonl imported from disk. */
export function RecordingCanvas() {
  const [recording, setRecording] = useState<Recording>();
  const [rootId, setRootId] = useState("");
  const [recordingId, setRecordingId] = useState("");
  const [selectedNode, setSelected] = useState<WorkflowNode>();
  // Select actions only: subscribing to inspection state would re-render the canvas on every selection.
  const select = useInspectionStore(s => s.select);
  const inspectRecording = useInspectionStore(s => s.setRecording);
  function setSelectedNode(node: WorkflowNode | undefined) { setSelected(node); select(node); }
  const [pendingNode, setPendingNode] = useState<WorkflowNode>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  const openRunId = useRunView(s => s.openRunId);
  const openRun = useRunView(s => s.openRun);
  async function load(read: () => Promise<string>, source: string) {
    const current = ++request.current;
    setLoading(true); setError("");
    try {
      const result = parseRecording(await read());
      if (current !== request.current) return;
      setRecording(result); inspectRecording(result); setRootId(result.tree.roots[0]?.invocation.id ?? "");
      setRecordingId(`${result.run.id}:${source}:${current}`);
      setSelectedNode(undefined); setPendingNode(undefined);
    } catch (reason) {
      if (current === request.current) setError(reason instanceof Error ? reason.message : "Cannot read recording.");
    } finally { if (current === request.current) setLoading(false); }
  }
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (openRunId) void loadRef.current(() => fetchTrace(openRunId), "run");
  }, [openRunId]);
  const graph = useMemo(() => recording && rootId ? projectCallTree(recording.tree, rootId) : undefined, [recording, rootId]);
  const scope = recording?.tree.byId.get(rootId);
  const entryId = scope ? pathToRoot(scope)[0].invocation.id : "";
  function navigate(id: string) {
    if (!recording?.tree.byId.has(id)) return;
    setRootId(id); setSelectedNode(undefined); setPendingNode(undefined);
  }
  function openNode(node: WorkflowNode) {
    if (!recording) return;
    const target = openInvocation(recording.tree, rootId, node);
    if (target) navigate(target.invocation.id);
    else if (node.hasChildren && node.invocationIds.length > 1) setPendingNode(node);
  }
  return <div className="flex h-full min-h-0 flex-col gap-3">
    <label className="text-xs text-zinc-300">Import recording (.jsonl)
      <input className="ml-3" type="file" accept=".jsonl,application/json" onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) { openRun(undefined); void load(() => file.text(), "import"); }
      }} />
    </label>
    {loading && <p role="status">Loading recording…</p>}
    {error && <p role="alert" className="text-red-400">{error}</p>}
    {!recording && <p>Select a test in the explorer and record it to see its workflow, or import a trace.jsonl.</p>}
    {recording && <>
      <p className="text-xs text-zinc-400">{recording.run.testId}</p>
      {recording.tree.roots.length > 1 && <label>Root invocation <select value={entryId} onChange={event => navigate(event.target.value)}>
        {recording.tree.roots.map(root => <option key={root.invocation.id} value={root.invocation.id}>{root.symbol?.name ?? root.invocation.symbolId}</option>)}
      </select></label>}
      <ScopeNavigation tree={recording.tree} scopeId={rootId} onNavigate={navigate} pendingNode={pendingNode} onDismiss={() => setPendingNode(undefined)} />
      {selectedNode?.hasChildren && !selectedNode.invocationIds.includes(rootId) && !pendingNode && <button type="button" className="self-start rounded px-2 py-1 text-sm text-blue-300 hover:bg-zinc-800" onClick={() => openNode(selectedNode)}>
        Focus on {selectedNode.label}
      </button>}
      {graph ? <ReplayPanel key={recordingId} recording={recording} graph={graph} onNavigate={navigate}>{replay =>
        <div className="min-h-0 flex-1"><WorkflowCanvas key={recordingId} graph={graph} recordingId={recordingId} replay={replay}
          onNodeSelect={node => { setSelectedNode(node); }} onNodeDoubleClick={openNode} /></div>}
      </ReplayPanel> : <p>No invocations were recorded.</p>}
    </>}
  </div>;
}
