import type { Symbol as CodeSymbol } from "@rho-tracecanvas/contracts";
import type { CodebaseGraph } from "./codebaseGraph";

/**
 * Ids of the drawn nodes that match `query` (case-insensitive substring), or
 * undefined for an empty query. A module matches on its path or any of its
 * functions and classes, so a closed module still lights up for a function
 * inside it; a folder matches on its path or any module under it.
 */
export function searchMatches(graph: CodebaseGraph, query: string, modulePaths: readonly string[], symbols: readonly CodeSymbol[]): Set<string> | undefined {
  const q = query.trim().toLowerCase();
  if (!q) return undefined;
  const has = (text: string) => text.toLowerCase().includes(q);
  const withSymbol = new Set(symbols.filter(s => s.kind !== "module" && !s.qualifiedName.includes("<") && has(s.qualifiedName)).map(s => s.filePath));
  const matching = modulePaths.filter(p => has(p) || withSymbol.has(p));
  const matches = new Set<string>();
  for (const node of graph.nodes) {
    const hit = node.kind === "symbol" ? has(node.label)
      : node.kind === "module" ? has(node.path) || withSymbol.has(node.path)
      : has(node.label) || matching.some(p => p.startsWith(`${node.path}/`));
    if (hit) matches.add(node.id);
  }
  return matches;
}
