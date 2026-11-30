import { useMemo, useRef, useState } from "react";
import { parseRecording, type Recording } from "./recording";
import { projectWorkflow } from "./graph/projection";
import { WorkflowCanvas } from "./WorkflowCanvas";

/** Local recordings are the source until recording retrieval endpoints are available. */
export function RecordingCanvas() {
  const [recording, setRecording] = useState<Recording>();
  const [rootId, setRootId] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  const graph = useMemo(() => recording && rootId ? projectWorkflow(recording.tree, rootId) : undefined, [recording, rootId]);
  return <div className="flex h-full min-h-0 flex-col gap-3">
    <label className="text-xs text-zinc-300">Import recording (.jsonl)
      <input className="ml-3" type="file" accept=".jsonl,application/json" onChange={async event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        const current = ++request.current;
        setLoading(true); setError("");
        try {
          const result = parseRecording(await file.text());
          if (current !== request.current) return;
          setRecording(result); setRootId(result.tree.roots[0]?.invocation.id ?? "");
        } catch (reason) {
          if (current === request.current) setError(reason instanceof Error ? reason.message : "Cannot read recording.");
        } finally { if (current === request.current) setLoading(false); }
      }} />
    </label>
    {loading && <p role="status">Loading recording…</p>}
    {error && <p role="alert" className="text-red-400">{error}</p>}
    {!recording && <p>Record a test to see its workflow. Import its trace.jsonl to open it here.</p>}
    {recording && <>
      <p className="text-xs text-zinc-400">{recording.run.testId}</p>
      {recording.tree.roots.length > 1 && <label>Root invocation <select value={rootId} onChange={event => setRootId(event.target.value)}>
        {recording.tree.roots.map(root => <option key={root.invocation.id} value={root.invocation.id}>{root.symbol?.name ?? root.invocation.symbolId}</option>)}
      </select></label>}
      <div className="min-h-0 flex-1">{graph ? <WorkflowCanvas graph={graph} /> : <p>No invocations were recorded.</p>}</div>
    </>}
  </div>;
}
