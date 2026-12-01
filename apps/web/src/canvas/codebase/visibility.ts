import type { ImportGraph } from "../../api/codebase";

/** What the user has hidden from the codebase canvas this session. */
export interface HiddenPaths {
  /** Files and folders unticked in the file tree; a folder hides everything under it. */
  paths: ReadonlySet<string>;
  /** Glob patterns, gitignore style: `tests/**`, `*_test.py`, `migrations/`. */
  patterns: readonly string[];
}

export const NOTHING_HIDDEN: HiddenPaths = { paths: new Set(), patterns: [] };

/** `path` itself and each folder above it, nearest last: `a/b/c.py` → `a`, `a/b`, `a/b/c.py`. */
export function ancestry(path: string): string[] {
  const parts = path.split("/");
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
}

/**
 * A glob as a regular expression over a whole path. `*` and `?` stay within one
 * folder, `**` spans folders. A pattern without a slash (other than a trailing
 * one) matches a file or folder name at any depth, as in `.gitignore`.
 */
export function globToRegExp(pattern: string): RegExp | undefined {
  let glob = pattern.trim().replace(/^\.\//, "");
  if (!glob || glob.startsWith("#")) return undefined;
  glob = glob.replace(/\/+$/, "");
  const anchored = glob.includes("/");
  glob = glob.replace(/^\//, "");
  let source = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      // `**/` matches zero or more folders; a bare `**` matches anything.
      if (glob[i + 2] === "/") { source += "(?:.*/)?"; i += 2; } else { source += ".*"; i += 1; }
    } else if (c === "*") source += "[^/]*";
    else if (c === "?") source += "[^/]";
    else source += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(anchored ? `^${source}$` : `^(?:.*/)?${source}$`);
}

/** A predicate for "is this module hidden": hidden itself, inside a hidden folder, or matched by a pattern. */
export function hiddenMatcher({ paths, patterns }: HiddenPaths): (path: string) => boolean {
  const globs = patterns.map(globToRegExp).filter((g): g is RegExp => g !== undefined);
  if (paths.size === 0 && globs.length === 0) return () => false;
  // A pattern can name a folder (`tests`), so check every folder above the file too.
  return path => ancestry(path).some(p => paths.has(p) || globs.some(g => g.test(p)));
}

/** The import graph without hidden modules or any import that touches one. */
export function withoutHidden(imports: ImportGraph, hidden: HiddenPaths): ImportGraph {
  const isHidden = hiddenMatcher(hidden);
  const modules = imports.modules.filter(m => !isHidden(m.path));
  if (modules.length === imports.modules.length) return imports;
  const kept = new Set(modules.map(m => m.path));
  return { modules, imports: imports.imports.filter(i => kept.has(i.sourcePath) && kept.has(i.targetPath)) };
}

export interface PathFolder { kind: "folder"; name: string; path: string; children: PathEntry[]; files: number; }
export interface PathFile { kind: "file"; name: string; path: string; }
export type PathEntry = PathFolder | PathFile;

/** Folders and files of the given module paths, folders first, each sorted by name. */
export function pathTree(paths: Iterable<string>): PathEntry[] {
  const root: PathFolder = { kind: "folder", name: "", path: "", children: [], files: 0 };
  for (const path of paths) {
    const parts = path.split("/");
    let folder = root;
    folder.files++;
    for (const [i, name] of parts.slice(0, -1).entries()) {
      let next = folder.children.find((c): c is PathFolder => c.kind === "folder" && c.name === name);
      if (!next) { next = { kind: "folder", name, path: parts.slice(0, i + 1).join("/"), children: [], files: 0 }; folder.children.push(next); }
      folder = next;
      folder.files++;
    }
    folder.children.push({ kind: "file", name: parts.at(-1)!, path });
  }
  const sort = (folder: PathFolder) => {
    folder.children.sort((a, b) => a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "folder" ? -1 : 1);
    for (const child of folder.children) if (child.kind === "folder") sort(child);
  };
  sort(root);
  return root.children;
}

/**
 * Tick or untick one file or folder. Unticking a folder replaces any entries
 * under it; ticking it again shows everything under it.
 */
export function toggleHidden(paths: ReadonlySet<string>, path: string): Set<string> {
  const inside = (p: string) => p === path || p.startsWith(`${path}/`);
  const next = new Set([...paths].filter(p => !inside(p)));
  if (!paths.has(path)) next.add(path);
  return next;
}
