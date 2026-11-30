import { lazy, Suspense, useState } from "react";
import type { Symbol as CodeSymbol } from "@rho-tracecanvas/contracts";
import { useSource } from "../api/source";
import { useStaleness } from "../analysis/staleness";
import { useInspectionStore } from "../stores/inspection";

// Monaco is large: load it only when source is first shown.
const MonacoSource = lazy(() => import("./MonacoSource"));

interface Props { workspaceId?: string; symbol?: CodeSymbol; markLine?: number; }

/** The selected function's source: the version recorded with the run when the trace has it, else the workspace file. */
export function SourceViewer({ workspaceId, symbol, markLine }: Props) {
  const recorded = useInspectionStore(s => symbol ? s.recording?.sources.get(symbol.filePath) : undefined);
  const staleness = useStaleness();
  const fileState = staleness.status === "unknown" || !symbol ? undefined : staleness.files.get(symbol.filePath);
  const [preferCurrent, setPreferCurrent] = useState(false);
  // The recorded text matches the recorded line numbers; prefer it whenever the trace carries it.
  const showRecorded = recorded?.content !== undefined && !preferCurrent;
  const query = useSource(showRecorded ? undefined : workspaceId, symbol?.filePath);
  if (!symbol) return <p className="text-zinc-500">No source location was recorded.</p>;
  const location = <p className="truncate font-mono text-xs text-zinc-400" title={symbol.filePath}>{symbol.filePath}:{symbol.startLine}–{symbol.endLine}</p>;
  const toggle = recorded?.content !== undefined && fileState === "changed" && <button type="button"
    className="self-start text-xs text-blue-300 hover:underline" onClick={() => setPreferCurrent(!preferCurrent)}>
    {showRecorded ? "Show current version" : "Show recorded version"}
  </button>;
  const editor = (path: string, content: string) => <div className="h-64 overflow-hidden rounded border border-zinc-800">
    <Suspense fallback={<p role="status" className="p-2 text-zinc-500">Loading editor…</p>}>
      <MonacoSource path={path} content={content} startLine={symbol.startLine} endLine={symbol.endLine}
        markLine={markLine && markLine >= symbol.startLine && markLine <= symbol.endLine ? markLine : undefined} />
    </Suspense>
  </div>;
  if (showRecorded) return <>
    {location}
    {fileState && fileState !== "unchanged" && <p role="note" className="text-xs text-amber-400">
      Showing the version recorded with this run; the file {fileState === "missing" ? "has since been deleted" : "has changed since"}.
    </p>}
    {toggle}
    {editor(recorded.path, recorded.content!)}
  </>;
  if (!workspaceId) return <>{location}<p className="text-zinc-500">Open the workspace to view its source.</p></>;
  if (query.isPending) return <>{location}<p role="status" className="text-zinc-500">Loading source…</p></>;
  if (query.isError) return <>{location}<p role="alert" className="text-red-400">{query.error.message}</p></>;
  return <>
    {location}
    {fileState === "changed" && <p role="note" className="text-xs text-amber-400">This file changed since the recording; showing the current version.</p>}
    {toggle}
    {editor(query.data.path, query.data.content)}
  </>;
}
