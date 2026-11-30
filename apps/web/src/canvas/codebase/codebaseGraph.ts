import type { Symbol as CodeSymbol } from "@rho-tracecanvas/contracts";
import type { ImportGraph, StaticCall } from "../../api/codebase";

export interface ModuleGraphNode {
  id: string;
  kind: "module";
  path: string;
  label: string;
  symbolCount: number;
  expanded: boolean;
}
export interface SymbolGraphNode {
  id: string;
  kind: "symbol";
  /** Id of the module node that contains it. */
  parentId: string;
  label: string;
  symbol: CodeSymbol;
}
export type CodebaseNode = ModuleGraphNode | SymbolGraphNode;

export interface CodebaseEdge {
  id: string;
  /** `import`: the source module imports the target. `call`: the source symbol calls the target (statically inferred). */
  kind: "import" | "call";
  source: string;
  target: string;
  count: number;
}

export interface CodebaseGraph { nodes: CodebaseNode[]; edges: CodebaseEdge[]; }

export const moduleNodeId = (path: string) => `module:${path}`;

/** Definitions worth a node: functions, methods and classes, not modules, lambdas or nested locals. */
export function drawableSymbols(symbols: Iterable<CodeSymbol>, path: string): CodeSymbol[] {
  return [...symbols]
    .filter(s => s.filePath === path && s.kind !== "module" && !s.qualifiedName.includes("<"))
    .sort((a, b) => a.startLine - b.startLine);
}

/**
 * One node per module with import edges between modules. An expanded module
 * also contains its functions and classes, with statically inferred call
 * edges wherever both ends are drawn. Calls into a collapsed module are not
 * drawn: its import edge already shows the dependency.
 */
export function projectCodebase(imports: ImportGraph, calls: StaticCall[], symbols: CodeSymbol[], expanded: ReadonlySet<string>): CodebaseGraph {
  const nodes: CodebaseNode[] = [];
  const known = new Set(imports.modules.map(m => m.path));
  const drawn = new Set<string>();
  for (const module of imports.modules) {
    const id = moduleNodeId(module.path);
    const open = expanded.has(module.path);
    nodes.push({ id, kind: "module", path: module.path, label: module.path, symbolCount: module.symbolCount, expanded: open });
    if (!open) continue;
    for (const symbol of drawableSymbols(symbols, module.path)) {
      nodes.push({ id: symbol.id, kind: "symbol", parentId: id, label: symbol.qualifiedName, symbol });
      drawn.add(symbol.id);
    }
  }
  const edges: CodebaseEdge[] = [];
  for (const edge of imports.imports) {
    if (!known.has(edge.sourcePath) || !known.has(edge.targetPath)) continue;
    const source = moduleNodeId(edge.sourcePath), target = moduleNodeId(edge.targetPath);
    edges.push({ id: `import:${source}->${target}`, kind: "import", source, target, count: 1 });
  }
  for (const call of calls) {
    if (call.callerId === call.calleeId || !drawn.has(call.callerId) || !drawn.has(call.calleeId)) continue;
    edges.push({ id: `call:${call.callerId}->${call.calleeId}`, kind: "call", source: call.callerId, target: call.calleeId, count: call.count });
  }
  return { nodes, edges };
}
