import { createContext, useContext, useMemo } from "react";
import { useStaticIndex } from "../api/symbols";
import { useActiveWorkspace } from "../api/workspaces";
import { useInspectionStore } from "../stores/inspection";
import type { Correlation } from "./correlate";

export interface SymbolDocs {
  signature?: string;
  docstring?: string;
  location: string;
  status: Correlation["status"];
}

type DocsLookup = (symbolId: string) => SymbolDocs | undefined;
export const SymbolDocsContext = createContext<DocsLookup>(() => undefined);

/** Static documentation for a recorded symbol id, or undefined until the index loads. */
export function useSymbolDocs(symbolId: string) { return useContext(SymbolDocsContext)(symbolId); }

/** Supplies canvas nodes with docs for the open recording from the workspace's static index. */
export function SymbolDocsProvider({ children }: { children: React.ReactNode }) {
  const workspaceId = useActiveWorkspace()?.id;
  const index = useStaticIndex(workspaceId).data;
  const recording = useInspectionStore(s => s.recording);
  const lookup = useMemo<DocsLookup>(() => {
    if (!index || !recording) return () => undefined;
    const cache = new Map<string, SymbolDocs | undefined>();
    return symbolId => {
      if (cache.has(symbolId)) return cache.get(symbolId);
      const recorded = recording.tree.symbols.get(symbolId);
      let docs: SymbolDocs | undefined;
      if (recorded) {
        const match = index.correlate(recorded);
        docs = match.status === "missing"
          ? { status: "missing", location: recorded.filePath }
          : { status: match.status, signature: match.symbol.signature, docstring: match.symbol.docstring,
            location: `${match.symbol.filePath}:${match.symbol.startLine}` };
      }
      cache.set(symbolId, docs);
      return docs;
    };
  }, [index, recording]);
  return <SymbolDocsContext.Provider value={lookup}>{children}</SymbolDocsContext.Provider>;
}

/** First paragraph of a docstring, the part worth showing in a hover card. */
export function docSummary(docstring: string | undefined, maxChars = 280): string | undefined {
  const first = docstring?.split(/\n\s*\n/)[0]?.replace(/\s+/g, " ").trim();
  if (!first) return undefined;
  return first.length > maxChars ? `${first.slice(0, maxChars - 1)}…` : first;
}
