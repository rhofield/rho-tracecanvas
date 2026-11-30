import { useQuery } from "@tanstack/react-query";
import type { Symbol as CodeSymbol } from "@rho-tracecanvas/contracts";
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

export interface SymbolReference { symbol: CodeSymbol; filePath: string; line: number; }
export interface SymbolNavigation { symbol: CodeSymbol; callers: SymbolReference[]; callees: SymbolReference[]; }

export async function fetchNavigation(workspaceId: string, symbolId: string): Promise<SymbolNavigation> {
  const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/navigation?symbol=${encodeURIComponent(symbolId)}`);
  if (response.status === 404) throw new Error("This symbol is not defined in the current source.");
  if (!response.ok) throw new Error(`Failed to load references (${response.status}).`);
  return response.json();
}

/** Statically resolved callers and callees of one symbol. */
export function useSymbolNavigation(workspaceId: string | undefined, symbolId: string | undefined) {
  return useQuery({
    queryKey: ["navigation", workspaceId, symbolId],
    queryFn: () => fetchNavigation(workspaceId!, symbolId!),
    enabled: Boolean(workspaceId && symbolId),
    staleTime: 30_000,
    retry: false,
  });
}

export interface BranchArm { label: string; startLine: number | null; endLine: number | null; }
export interface BranchPoint { id: string; symbolId: string; kind: string; line: number; arms: BranchArm[]; }

export async function fetchBranches(workspaceId: string, symbolId: string): Promise<BranchPoint[]> {
  const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/branches?symbol=${encodeURIComponent(symbolId)}`);
  if (!response.ok) throw new Error(`Failed to index branches (${response.status}).`);
  return response.json();
}

/** Prototype: static branch points inside one symbol. */
export function useBranches(workspaceId: string | undefined, symbolId: string | undefined) {
  return useQuery({
    queryKey: ["branches", workspaceId, symbolId],
    queryFn: () => fetchBranches(workspaceId!, symbolId!),
    enabled: Boolean(workspaceId && symbolId),
    staleTime: 30_000,
    retry: false,
  });
}
