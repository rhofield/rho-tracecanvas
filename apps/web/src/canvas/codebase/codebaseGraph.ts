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
/** A collapsed folder standing in for every module under it. */
export interface FolderGraphNode {
  id: string;
  kind: "folder";
  path: string;
  label: string;
  moduleCount: number;
}
export type CodebaseNode = ModuleGraphNode | SymbolGraphNode | FolderGraphNode;

export interface CodebaseEdge {
  id: string;
  /** `import`: the source module imports the target. `call`: the source symbol calls the target (statically inferred). */
  kind: "import" | "call";
  source: string;
  target: string;
  /** Calls: call sites. Imports: how many module imports the edge stands for (more than one once folders are collapsed). */
  count: number;
}

export interface CodebaseGraph { nodes: CodebaseNode[]; edges: CodebaseEdge[]; }

export const moduleNodeId = (path: string) => `module:${path}`;
export const folderNodeId = (path: string) => `folder:${path}`;

/** The outermost collapsed folder holding `path`, if any. */
export function collapsedFolderOf(path: string, collapsed: ReadonlySet<string>): string | undefined {
  if (collapsed.size === 0) return undefined;
  const parts = path.split("/");
  for (let i = 1; i < parts.length; i++) {
    const folder = parts.slice(0, i).join("/");
    if (collapsed.has(folder)) return folder;
  }
  return undefined;
}

/** Every folder exactly `depth` levels down (1 = top level) that holds at least one of the paths. */
export function foldersAtDepth(paths: Iterable<string>, depth: number): Set<string> {
  const folders = new Set<string>();
  for (const path of paths) {
    const parts = path.split("/");
    if (parts.length > depth) folders.add(parts.slice(0, depth).join("/"));
  }
  return folders;
}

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
 *
 * Modules inside a collapsed folder are drawn as that one folder node; their
 * imports are merged into one edge per pair of drawn nodes, counting the
 * imports it stands for, and imports inside the folder are dropped.
 */
export function projectCodebase(imports: ImportGraph, calls: StaticCall[], symbols: CodeSymbol[], expanded: ReadonlySet<string>, collapsedFolders: ReadonlySet<string> = new Set()): CodebaseGraph {
  const nodes: CodebaseNode[] = [];
  const known = new Map<string, string>();
  const folders = new Map<string, FolderGraphNode>();
  const drawn = new Set<string>();
  for (const module of imports.modules) {
    const folder = collapsedFolderOf(module.path, collapsedFolders);
    if (folder !== undefined) {
      const id = folderNodeId(folder);
      let node = folders.get(folder);
      if (!node) { node = { id, kind: "folder", path: folder, label: `${folder}/`, moduleCount: 0 }; folders.set(folder, node); nodes.push(node); }
      node.moduleCount++;
      known.set(module.path, id);
      continue;
    }
    const id = moduleNodeId(module.path);
    known.set(module.path, id);
    const open = expanded.has(module.path);
    nodes.push({ id, kind: "module", path: module.path, label: module.path, symbolCount: module.symbolCount, expanded: open });
    if (!open) continue;
    for (const symbol of drawableSymbols(symbols, module.path)) {
      nodes.push({ id: symbol.id, kind: "symbol", parentId: id, label: symbol.qualifiedName, symbol });
      drawn.add(symbol.id);
    }
  }
  const edges: CodebaseEdge[] = [];
  const merged = new Map<string, CodebaseEdge>();
  for (const edge of imports.imports) {
    const source = known.get(edge.sourcePath), target = known.get(edge.targetPath);
    if (!source || !target || source === target) continue;
    const id = `import:${source}->${target}`;
    const existing = merged.get(id);
    if (existing) { existing.count++; continue; }
    const added: CodebaseEdge = { id, kind: "import", source, target, count: 1 };
    merged.set(id, added);
    edges.push(added);
  }
  for (const call of calls) {
    if (call.callerId === call.calleeId || !drawn.has(call.callerId) || !drawn.has(call.calleeId)) continue;
    edges.push({ id: `call:${call.callerId}->${call.calleeId}`, kind: "call", source: call.callerId, target: call.calleeId, count: call.count });
  }
  return { nodes, edges };
}
