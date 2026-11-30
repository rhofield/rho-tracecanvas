import { useState } from "react";
import type { Symbol as CodeSymbol } from "@rho-tracecanvas/contracts";
import { useStaticIndex, useSymbolNavigation, type SymbolReference } from "../api/symbols";
import { useSymbolNavigation as useNavStore } from "../stores/symbolNavigation";
import { SourceViewer } from "./SourceViewer";

const MAX_RESULTS = 50;

/** Case-insensitive name search over definitions, best matches (name prefix) first. */
export function searchSymbols(symbols: CodeSymbol[], query: string, limit = MAX_RESULTS): CodeSymbol[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const rank = (s: CodeSymbol) => s.name.toLowerCase().startsWith(needle) ? 0 : 1;
  return symbols
    .filter(s => s.kind !== "module" && s.qualifiedName.toLowerCase().includes(needle))
    .sort((a, b) => rank(a) - rank(b) || a.qualifiedName.localeCompare(b.qualifiedName) || a.filePath.localeCompare(b.filePath))
    .slice(0, limit);
}

function SymbolButton({ symbol, detail, onOpen }: { symbol: CodeSymbol; detail: string; onOpen: (id: string) => void }) {
  return <li>
    <button type="button" onClick={() => onOpen(symbol.id)} className="w-full rounded px-1 py-0.5 text-left hover:bg-zinc-800">
      <span className="font-mono text-xs text-zinc-100">{symbol.qualifiedName}</span>
      <span className="block truncate text-[11px] text-zinc-500">{detail}</span>
    </button>
  </li>;
}

function References({ title, refs, onOpen }: { title: string; refs: SymbolReference[]; onOpen: (id: string) => void }) {
  return <section aria-label={title}>
    <h4 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">{title} ({refs.length})</h4>
    {refs.length === 0
      ? <p className="text-xs text-zinc-500">None found statically.</p>
      : <ul>{refs.map(ref => <SymbolButton key={`${ref.symbol.id}:${ref.filePath}:${ref.line}`} symbol={ref.symbol}
        detail={`${ref.filePath}:${ref.line}`} onOpen={onOpen} />)}</ul>}
  </section>;
}

function SymbolDetail({ workspaceId, symbolId }: { workspaceId: string; symbolId: string }) {
  const { open, back, close, history } = useNavStore();
  const query = useSymbolNavigation(workspaceId, symbolId);
  return <div className="flex flex-col gap-2">
    <div className="flex gap-2 text-xs">
      <button type="button" className="text-blue-300 hover:underline" onClick={history.length > 1 ? back : close}>
        {history.length > 1 ? "← Back" : "← Search"}
      </button>
    </div>
    {query.isPending && <p role="status" className="text-zinc-500">Loading references…</p>}
    {query.isError && <p role="alert" className="text-red-400">{query.error.message}</p>}
    {query.data && <>
      <p className="font-mono text-xs text-zinc-100">{query.data.symbol.qualifiedName}</p>
      {query.data.symbol.signature && <code className="whitespace-pre-wrap break-words font-mono text-xs text-sky-300">{query.data.symbol.signature}</code>}
      {query.data.symbol.docstring && <p className="whitespace-pre-wrap text-xs text-zinc-300">{query.data.symbol.docstring}</p>}
      <References title="Called by" refs={query.data.callers} onOpen={open} />
      <References title="Calls" refs={query.data.callees} onOpen={open} />
      <SourceViewer workspaceId={workspaceId} symbol={query.data.symbol} />
    </>}
  </div>;
}

/** Find a definition by name and walk its static callers and callees; `children` shows while nothing is searched. */
export function SymbolBrowser({ workspaceId, children }: { workspaceId?: string; children?: React.ReactNode }) {
  const [text, setText] = useState("");
  const index = useStaticIndex(workspaceId);
  const { history, open } = useNavStore();
  const current = history.at(-1);
  if (!workspaceId) return null;
  if (current) return <SymbolDetail workspaceId={workspaceId} symbolId={current} />;
  const results = index.data ? searchSymbols(index.data.symbols, text) : [];
  return <div className="flex flex-col gap-2">
    <input type="search" aria-label="Search symbols" placeholder="Search functions and classes" value={text}
      onChange={event => setText(event.target.value)}
      className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100" />
    {index.isPending && <p role="status" className="text-xs text-zinc-500">Indexing source…</p>}
    {index.isError && <p role="alert" className="text-xs text-red-400">{index.error.message}</p>}
    {text.trim() && index.data && (results.length === 0
      ? <p className="text-xs text-zinc-500">No matching definitions.</p>
      : <ul aria-label="Symbol results">{results.map(s => <SymbolButton key={s.id} symbol={s} detail={`${s.filePath}:${s.startLine}`} onOpen={open} />)}</ul>)}
    {!text.trim() && children}
  </div>;
}
