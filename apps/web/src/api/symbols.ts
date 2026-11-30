import { useQuery } from "@tanstack/react-query";
import type { Symbol as CodeSymbol } from "@codeflow/contracts";
import { StaticIndex } from "../analysis/correlate";

export interface ParseFailure { path: string; message: string; line?: number | null; }
export interface SymbolListing { symbols: CodeSymbol[]; failures: ParseFailure[]; }

export async function fetchSymbols(workspaceId: string): Promise<SymbolListing> {
  const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/symbols`);
  if (!response.ok) throw new Error(`Failed to index the workspace (${response.status}).`);
  return response.json();
}

/** The workspace's static symbol index, built by parsing (never running) its source. */
export function useStaticIndex(workspaceId: string | undefined) {
  return useQuery({
    queryKey: ["symbols", workspaceId],
    queryFn: async () => new StaticIndex((await fetchSymbols(workspaceId!)).symbols),
    enabled: Boolean(workspaceId),
    staleTime: 30_000,
    retry: false,
  });
}
