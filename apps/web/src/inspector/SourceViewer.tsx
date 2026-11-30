import { lazy, Suspense } from "react";
import type { Symbol as CodeSymbol } from "@codeflow/contracts";
import { useSource } from "../api/source";
import { useStaleness } from "../analysis/staleness";

// Monaco is large: load it only when source is first shown.
const MonacoSource = lazy(() => import("./MonacoSource"));

interface Props { workspaceId?: string; symbol?: CodeSymbol; markLine?: number; }

/** The selected function's source, loaded from the open workspace. */
export function SourceViewer({ workspaceId, symbol, markLine }: Props) {
  const query = useSource(workspaceId, symbol?.filePath);
  const staleness = useStaleness();
  const fileState = staleness.status === "unknown" || !symbol ? undefined : staleness.files.get(symbol.filePath);
  if (!symbol) return <p className="text-zinc-500">No source location was recorded.</p>;
  const location = <p className="truncate font-mono text-xs text-zinc-400" title={symbol.filePath}>{symbol.filePath}:{symbol.startLine}–{symbol.endLine}</p>;
  if (!workspaceId) return <>{location}<p className="text-zinc-500">Open the workspace to view its source.</p></>;
  if (query.isPending) return <>{location}<p role="status" className="text-zinc-500">Loading source…</p></>;
  if (query.isError) return <>{location}<p role="alert" className="text-red-400">{query.error.message}</p></>;
  return <>
    {location}
    {fileState === "changed" && <p role="note" className="text-xs text-amber-400">This file changed since the recording; showing the current version.</p>}
    <div className="h-64 overflow-hidden rounded border border-zinc-800">
      <Suspense fallback={<p role="status" className="p-2 text-zinc-500">Loading editor…</p>}>
        <MonacoSource path={query.data.path} content={query.data.content} startLine={symbol.startLine} endLine={symbol.endLine}
          markLine={markLine && markLine >= symbol.startLine && markLine <= symbol.endLine ? markLine : undefined} />
      </Suspense>
    </div>
  </>;
}
