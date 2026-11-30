import type { Symbol as CodeSymbol } from "@rho-tracecanvas/contracts";
import { useStaticIndex } from "../api/symbols";
import { useSymbolNavigation } from "../stores/symbolNavigation";

interface Props { workspaceId?: string; symbol?: CodeSymbol; }

/** Signature, docstring and location of the recorded function, from the current source. */
export function DefinitionView({ workspaceId, symbol }: Props) {
  const query = useStaticIndex(workspaceId);
  const openSymbol = useSymbolNavigation(s => s.open);
  if (!symbol) return <p className="text-zinc-500">No definition was recorded.</p>;
  if (!workspaceId) return <p className="text-zinc-500">Open the workspace to see its definition.</p>;
  if (query.isPending) return <p role="status" className="text-zinc-500">Indexing source…</p>;
  if (query.isError) return <p role="alert" className="text-red-400">{query.error.message}</p>;
  const match = query.data.correlate(symbol);
  if (match.status === "missing") {
    return <p role="note" className="text-amber-400">{symbol.qualifiedName} is no longer defined in {symbol.filePath}.</p>;
  }
  const { signature, docstring, filePath, startLine, endLine } = match.symbol;
  return <div className="flex flex-col gap-1">
    {signature && <code className="whitespace-pre-wrap break-words font-mono text-xs text-sky-300">{signature}</code>}
    {docstring
      ? <p className="whitespace-pre-wrap text-xs text-zinc-300">{docstring}</p>
      : <p className="text-xs text-zinc-500">No docstring.</p>}
    <p className="font-mono text-xs text-zinc-500">{filePath}:{startLine}–{endLine}</p>
    {match.status === "moved" && <p role="note" className="text-xs text-amber-400">
      Moved since recording (was lines {symbol.startLine}–{symbol.endLine}).
    </p>}
    <button type="button" className="self-start text-xs text-blue-300 hover:underline" onClick={() => openSymbol(match.symbol.id)}>
      Show callers and calls
    </button>
  </div>;
}
