import { useMemo, useState } from "react";
import { useActiveWorkspace, useActiveWorkspaceId, useOpenWorkspace, useWorkspaces } from "../api/workspaces";
import { useStaticIndex } from "../api/symbols";
import { useSymbolNavigation } from "../stores/symbolNavigation";
import { SymbolBrowser } from "../inspector/SymbolBrowser";
import { TestExplorer } from "./TestExplorer";
import { RunHistory, useOpenFinishedRun } from "../executions/RunHistory";
import { buildModuleTree, isTestSymbol, type SymbolEntry, type TreeEntry } from "./moduleTree";

const KIND_BADGE: Record<string, string> = { class: "C", function: "ƒ", method: "m" };

function SymbolRow({ entry, depth, onOpen }: { entry: SymbolEntry; depth: number; onOpen: (id: string) => void }) {
  const { symbol } = entry;
  return <li>
    <button type="button" onClick={() => onOpen(symbol.id)} title={`${symbol.filePath}:${symbol.startLine}`}
      className="flex w-full items-center gap-1.5 rounded py-0.5 pr-1 text-left hover:bg-zinc-800" style={{ paddingLeft: `${depth * 0.75}rem` }}>
      <span aria-hidden className="w-3 shrink-0 text-center font-mono text-[10px] text-zinc-500">{KIND_BADGE[symbol.kind] ?? "·"}</span>
      <span className="truncate font-mono text-xs text-zinc-200">{symbol.name}</span>
      {isTestSymbol(symbol) && <span className="ml-auto text-[10px] text-emerald-400">test</span>}
    </button>
    {entry.children.length > 0 && <ul>{entry.children.map(c => <SymbolRow key={c.symbol.id} entry={c} depth={depth + 1} onOpen={onOpen} />)}</ul>}
  </li>;
}

function TreeRow({ entry, depth, onOpen }: { entry: TreeEntry; depth: number; onOpen: (id: string) => void }) {
  const [open, setOpen] = useState(depth === 0 && entry.kind === "dir");
  const empty = entry.kind === "file" && entry.symbols.length === 0;
  return <li>
    <button type="button" aria-expanded={empty ? undefined : open} disabled={empty} onClick={() => setOpen(!open)}
      className="flex w-full items-center gap-1 rounded py-0.5 pr-1 text-left text-xs hover:bg-zinc-800 disabled:hover:bg-transparent"
      style={{ paddingLeft: `${depth * 0.75}rem` }}>
      <span aria-hidden className="w-3 shrink-0 text-zinc-500">{empty ? "" : open ? "▾" : "▸"}</span>
      <span className={entry.kind === "dir" ? "text-zinc-300" : entry.isTest ? "text-emerald-300" : "text-zinc-200"}>
        {entry.name}{entry.kind === "dir" ? "/" : ""}
      </span>
    </button>
    {open && <ul>{entry.kind === "dir"
      ? entry.children.map(c => <TreeRow key={c.path} entry={c} depth={depth + 1} onOpen={onOpen} />)
      : entry.symbols.map(s => <SymbolRow key={s.symbol.id} entry={s} depth={depth + 1} onOpen={onOpen} />)}</ul>}
  </li>;
}

function ModuleTree({ workspaceId }: { workspaceId: string }) {
  const index = useStaticIndex(workspaceId);
  const open = useSymbolNavigation(s => s.open);
  const tree = useMemo(() => index.data ? buildModuleTree(index.data.symbols) : [], [index.data]);
  if (!index.data) return null;
  if (tree.length === 0) return <p className="text-xs text-zinc-500">No Python modules found.</p>;
  return <nav aria-label="Modules"><ul>{tree.map(e => <TreeRow key={e.path} entry={e} depth={0} onOpen={open} />)}</ul></nav>;
}

function OpenFolder() {
  const [path, setPath] = useState("");
  const opener = useOpenWorkspace();
  return <form className="flex flex-col gap-1" onSubmit={event => {
    event.preventDefault();
    if (path.trim()) opener.mutate(path.trim(), { onSuccess: () => setPath("") });
  }}>
    <div className="flex gap-1">
      <input aria-label="Folder path" placeholder="/path/to/project" value={path} onChange={e => setPath(e.target.value)}
        className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100" />
      <button type="submit" disabled={opener.isPending} className="rounded px-2 py-1 text-xs text-blue-300 hover:bg-zinc-800">Open</button>
    </div>
    {opener.isError && <p role="alert" className="text-xs text-red-400">{opener.error.message}</p>}
  </form>;
}

/** Repository explorer: pick a workspace, browse its modules, classes and functions, search definitions. */
export function WorkspaceExplorer() {
  const { data, isPending, isError } = useWorkspaces();
  const workspace = useActiveWorkspace();
  const choose = useActiveWorkspaceId(s => s.choose);
  const closeSymbol = useSymbolNavigation(s => s.close);
  const [tab, setTab] = useState<"tests" | "files" | "history">("tests");
  useOpenFinishedRun(workspace?.id);
  if (isPending) return <p>Loading workspace…</p>;
  if (isError) return <p className="text-red-400">Cannot reach the TraceCanvas server.</p>;
  return <div className="flex flex-col gap-3">
    {data.length > 1 && workspace
      ? <select aria-label="Workspace" value={workspace.id} onChange={e => { choose(e.target.value); closeSymbol(); }}
        className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs">
        {data.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
      </select>
      : workspace && <p className="font-medium text-zinc-100">{workspace.name}</p>}
    {workspace ? <p className="truncate text-xs text-zinc-500" title={workspace.root}>{workspace.root}</p> : <p>No workspace open.</p>}
    <OpenFolder />
    {workspace && <>
      <div role="tablist" aria-label="Explorer view" className="flex gap-1 border-b border-zinc-800 text-xs">
        {(["tests", "files", "history"] as const).map(name => <button key={name} type="button" role="tab" aria-selected={tab === name}
          onClick={() => setTab(name)}
          className={`px-2 py-1 capitalize ${tab === name ? "border-b-2 border-blue-400 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"}`}>{name}</button>)}
      </div>
      {tab === "tests" && <TestExplorer key={workspace.id} workspace={workspace} />}
      {tab === "history" && <RunHistory workspaceId={workspace.id} />}
      {tab === "files" && <SymbolBrowser key={workspace.id} workspaceId={workspace.id}><ModuleTree workspaceId={workspace.id} /></SymbolBrowser>}
    </>}
  </div>;
}
