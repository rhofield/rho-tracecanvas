import type { Symbol as CodeSymbol } from "@rho-tracecanvas/contracts";

export interface SymbolEntry { symbol: CodeSymbol; children: SymbolEntry[]; }
export interface FileEntry { kind: "file"; name: string; path: string; symbols: SymbolEntry[]; isTest: boolean; }
export interface DirEntry { kind: "dir"; name: string; path: string; children: TreeEntry[]; }
export type TreeEntry = DirEntry | FileEntry;

const TEST_FILE = /(^|\/)(test_[^/]*|[^/]*_test)\.py$/;

/** pytest's default discovery: `test_*` functions, `Test*` classes, in test files. */
export function isTestSymbol(symbol: CodeSymbol): boolean {
  if (!TEST_FILE.test(symbol.filePath)) return false;
  return symbol.kind === "class" ? symbol.name.startsWith("Test") : symbol.name.startsWith("test");
}

function sortEntries(entries: TreeEntry[]): TreeEntry[] {
  return entries.sort((a, b) => a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "dir" ? -1 : 1);
}

/** Directory → module → class → method tree of a workspace, from its static symbol index. */
export function buildModuleTree(symbols: CodeSymbol[]): TreeEntry[] {
  const byParent = new Map<string, CodeSymbol[]>();
  const modules = new Set(symbols.filter(s => s.kind === "module").map(s => s.id));
  const files = new Map<string, CodeSymbol[]>();
  for (const s of symbols) {
    if (!files.has(s.filePath)) files.set(s.filePath, []);
    if (s.kind === "module") continue;
    const parent = s.parentSymbolId && !modules.has(s.parentSymbolId) ? s.parentSymbolId : undefined;
    if (parent) {
      byParent.set(parent, [...byParent.get(parent) ?? [], s]);
    } else files.get(s.filePath)!.push(s);
  }
  const entry = (symbol: CodeSymbol): SymbolEntry => ({
    symbol,
    children: (byParent.get(symbol.id) ?? []).sort((a, b) => a.startLine - b.startLine).map(entry),
  });

  const root: DirEntry = { kind: "dir", name: "", path: "", children: [] };
  for (const [path, top] of files) {
    const parts = path.split("/");
    let dir = root;
    for (const [i, name] of parts.slice(0, -1).entries()) {
      const dirPath = parts.slice(0, i + 1).join("/");
      let next = dir.children.find((c): c is DirEntry => c.kind === "dir" && c.name === name);
      if (!next) { next = { kind: "dir", name, path: dirPath, children: [] }; dir.children.push(next); }
      dir = next;
    }
    dir.children.push({
      kind: "file", name: parts.at(-1)!, path, isTest: TEST_FILE.test(path),
      symbols: top.sort((a, b) => a.startLine - b.startLine).map(entry),
    });
  }
  const sortDeep = (d: DirEntry) => { sortEntries(d.children); d.children.forEach(c => c.kind === "dir" && sortDeep(c)); };
  sortDeep(root);
  return root.children;
}
