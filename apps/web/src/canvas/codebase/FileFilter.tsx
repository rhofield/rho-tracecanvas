import { useEffect, useMemo, useRef, useState } from "react";
import { hiddenMatcher, pathTree, toggleHidden, type HiddenPaths, type PathEntry } from "./visibility";

interface Props {
  /** Every module path in the project, hidden or not. */
  modules: readonly string[];
  hidden: HiddenPaths;
  onChange: (hidden: HiddenPaths) => void;
}

function Row({ entry, depth, hidden, isHidden, under, onToggle, open, onOpen }: {
  entry: PathEntry; depth: number; hidden: HiddenPaths; isHidden: (path: string) => boolean;
  /** Hidden because a folder above it, or a pattern, hides it: its tick can't be changed here. */
  under: boolean;
  onToggle: (path: string) => void; open: ReadonlySet<string>; onOpen: (path: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const own = hidden.paths.has(entry.path);
  const byPattern = !own && !under && isHidden(entry.path);
  const folderFiles = entry.kind === "folder" ? filesOf(entry) : [];
  const hiddenFiles = folderFiles.filter(isHidden).length;
  const checked = !own && !under && !byPattern && (entry.kind === "file" || hiddenFiles < folderFiles.length);
  const partial = entry.kind === "folder" && checked && hiddenFiles > 0;
  useEffect(() => { if (ref.current) ref.current.indeterminate = partial; }, [partial]);
  const expanded = open.has(entry.path);
  return <li>
    <div className="flex items-center gap-1 py-0.5" style={{ paddingLeft: depth * 12 }}>
      {entry.kind === "folder"
        ? <button type="button" className="w-4 text-zinc-500 hover:text-zinc-200" aria-label={`${expanded ? "Collapse" : "Expand"} ${entry.path}`} aria-expanded={expanded} onClick={() => onOpen(entry.path)}>{expanded ? "▾" : "▸"}</button>
        : <span className="w-4" />}
      <label className={`flex min-w-0 flex-1 items-center gap-1.5 ${checked || partial ? "text-zinc-200" : "text-zinc-500"}`} title={byPattern ? `${entry.path} (hidden by a pattern)` : entry.path}>
        <input ref={ref} type="checkbox" checked={checked} disabled={under || byPattern} onChange={() => onToggle(entry.path)} aria-label={`Show ${entry.path}`} />
        <span className="truncate font-mono">{entry.name}{entry.kind === "folder" ? "/" : ""}</span>
        {entry.kind === "folder" && <span className="ml-auto shrink-0 text-zinc-500">{folderFiles.length - hiddenFiles}/{folderFiles.length}</span>}
      </label>
    </div>
    {entry.kind === "folder" && expanded && <ul>{entry.children.map(child =>
      <Row key={child.path} entry={child} depth={depth + 1} hidden={hidden} isHidden={isHidden} under={under || own}
        onToggle={onToggle} open={open} onOpen={onOpen} />)}</ul>}
  </li>;
}

function filesOf(entry: PathEntry): string[] {
  return entry.kind === "file" ? [entry.path] : entry.children.flatMap(filesOf);
}

/** Tick files and folders to show on the codebase canvas, or hide them by pattern. Lasts for this session. */
export function FileFilter({ modules, hidden, onChange }: Props) {
  const tree = useMemo(() => pathTree(modules), [modules]);
  const isHidden = useMemo(() => hiddenMatcher(hidden), [hidden]);
  const shown = useMemo(() => modules.filter(m => !isHidden(m)).length, [modules, isHidden]);
  // Top-level folders start open so the tree shows something useful straight away.
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(tree.flatMap(e => e.kind === "folder" ? [e.path] : [])));
  const [patterns, setPatterns] = useState(hidden.patterns.join("\n"));
  const toggleOpen = (path: string) => setOpen(previous => {
    const next = new Set(previous);
    if (next.has(path)) next.delete(path); else next.add(path);
    return next;
  });
  return <aside aria-label="Files on canvas" className="flex min-h-0 w-60 shrink-0 flex-col gap-2 overflow-hidden rounded border border-zinc-800 bg-zinc-900/60 p-2 text-xs">
    <div className="flex items-center justify-between">
      <span className="text-zinc-400" role="status">Showing {shown} of {modules.length} files</span>
      <button type="button" className="text-blue-300 hover:underline disabled:text-zinc-600 disabled:no-underline" disabled={shown === modules.length}
        onClick={() => { setPatterns(""); onChange({ paths: new Set(), patterns: [] }); }}>Show all</button>
    </div>
    <label className="flex flex-col gap-1 text-zinc-400">
      Hide patterns, one per line
      <textarea rows={3} spellCheck={false} placeholder={"tests/**\n*_test.py\nmigrations/"} value={patterns}
        className="resize-y rounded border border-zinc-700 bg-zinc-950 p-1 font-mono text-zinc-200"
        onChange={event => {
          setPatterns(event.target.value);
          onChange({ ...hidden, patterns: event.target.value.split("\n").map(p => p.trim()).filter(Boolean) });
        }} />
    </label>
    <ul className="min-h-0 flex-1 overflow-auto" aria-label="File tree">
      {tree.map(entry => <Row key={entry.path} entry={entry} depth={0} hidden={hidden} isHidden={isHidden} under={false}
        onToggle={path => onChange({ ...hidden, paths: toggleHidden(hidden.paths, path) })} open={open} onOpen={toggleOpen} />)}
    </ul>
  </aside>;
}
