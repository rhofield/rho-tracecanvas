import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { Handle, MarkerType, Position, ReactFlow, useReactFlow, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useImportGraph, useStaticCalls } from "../../api/codebase";
import { useStaticIndex } from "../../api/symbols";
import { useSymbolNavigation } from "../../stores/symbolNavigation";
import { useLayoutStore } from "../../stores/layout";
import { ViewportTools } from "../ViewportTools";
import { foldersAtDepth, projectCodebase, type FolderGraphNode, type ModuleGraphNode, type SymbolGraphNode } from "./codebaseGraph";
import { layoutCodebase, type CodebaseLayout } from "./layout";
import { RoutedEdge, type RoutedFlowEdge } from "../edges/RoutedEdge";
import { keepAnchored, type Point } from "../viewport/anchor";
import { applyMoves, type MovedNodes } from "../viewport/moves";
import { FileFilter } from "./FileFilter";
import { ALL_EDGES, edgeShown, type EdgeFilter } from "./edgeFilter";
import { searchMatches } from "./search";
import { focusGraph, MAX_FOCUS_DEPTH, type Focus } from "./focus";
import { NOTHING_HIDDEN, withoutHidden, type HiddenPaths } from "./visibility";
import "./codebase.css";

type ModuleFlowNode = Node<{ module: ModuleGraphNode; onToggle: () => void; onCollapseFolder?: () => void; onFocus: () => void; focused: boolean }, "module">;
type SymbolFlowNode = Node<{ node: SymbolGraphNode; selected: boolean }, "symbol">;
type FolderFlowNode = Node<{ folder: FolderGraphNode; onExpand: () => void; onFocus: () => void; focused: boolean }, "folder">;

function NodeActions({ label, focused, onFocus, onCollapseFolder, folder }: { label: string; focused: boolean; onFocus: () => void; onCollapseFolder?: () => void; folder?: string }) {
  return <span className="codebase-module__actions">
    {!focused && <button type="button" className="nodrag" onClick={onFocus} aria-label={`Focus on ${label}`} title={`Focus on ${label} and its neighbours`}>◎</button>}
    {onCollapseFolder && <button type="button" className="nodrag" onClick={onCollapseFolder}
      aria-label={`Collapse ${folder}/ into one node`} title={`Collapse ${folder}/ into one node`}>⤒</button>}
  </span>;
}
type CodebaseFlowNode = ModuleFlowNode | SymbolFlowNode | FolderFlowNode;

const parentFolder = (path: string) => path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : undefined;

/** How deep to group modules into folder nodes; 0 draws every module. */
const GROUPINGS = [[0, "Every file"], [1, "Top-level folders"], [2, "Folders, 2 levels"], [3, "Folders, 3 levels"]] as const;

function ModuleNode({ data }: { data: ModuleFlowNode["data"] }) {
  const { module } = data;
  return <div className={`codebase-module${module.expanded ? " codebase-module--open" : ""}${data.focused ? " codebase-module--focused" : ""}`}>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <button type="button" className="codebase-module__title nodrag" aria-expanded={module.expanded} onClick={data.onToggle}
      title={module.expanded ? "Collapse module" : "Show functions and classes"}>
      <span aria-hidden="true">{module.expanded ? "▾" : "▸"}</span> {module.label}
    </button>
    <NodeActions label={module.path} focused={data.focused} onFocus={data.onFocus} onCollapseFolder={data.onCollapseFolder} folder={parentFolder(module.path)} />
    {!module.expanded && <span className="codebase-module__meta">{module.symbolCount} {module.symbolCount === 1 ? "definition" : "definitions"}</span>}
    <Handle type="source" position={Position.Right} isConnectable={false} />
  </div>;
}

function SymbolNode({ data }: { data: SymbolFlowNode["data"] }) {
  const { symbol } = data.node;
  return <div className={`codebase-symbol${data.selected ? " codebase-symbol--selected" : ""}`} title={symbol.signature ?? symbol.qualifiedName}>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <span className="codebase-symbol__icon" aria-hidden="true">{symbol.kind === "class" ? "C" : "ƒ"}</span>
    <span className="codebase-symbol__name">{data.node.label}</span>
    <Handle type="source" position={Position.Right} isConnectable={false} />
  </div>;
}

function FolderNode({ data }: { data: FolderFlowNode["data"] }) {
  const { folder } = data;
  return <div className={`codebase-module codebase-folder${data.focused ? " codebase-module--focused" : ""}`}>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <button type="button" className="codebase-module__title nodrag" aria-expanded={false} onClick={data.onExpand} title="Show the files and folders inside">
      <span aria-hidden="true">▸</span> {folder.label}
    </button>
    <span className="codebase-module__meta">{folder.moduleCount} {folder.moduleCount === 1 ? "file" : "files"}</span>
    <NodeActions label={folder.label} focused={data.focused} onFocus={data.onFocus} />
    <Handle type="source" position={Position.Right} isConnectable={false} />
  </div>;
}

const nodeTypes = { module: ModuleNode, symbol: SymbolNode, folder: FolderNode };
const edgeTypes = { routed: RoutedEdge };
const NO_MOVES: MovedNodes = new Map();

/**
 * Opening or closing a module rearranges the canvas; keep that module's header
 * where it was on screen, at the same zoom, instead of re-framing everything.
 */
function KeepAnchored({ layout, moved, anchor }: { layout: CodebaseLayout; moved: MovedNodes; anchor: MutableRefObject<{ id: string; at: Point } | undefined> }) {
  const { getViewport, setViewport } = useReactFlow();
  useLayoutEffect(() => {
    const pending = anchor.current;
    anchor.current = undefined;
    const after = pending && (moved.get(pending.id) ?? layout.boxes.get(pending.id));
    if (pending && after) void setViewport(keepAnchored(getViewport(), pending.at, after));
  }, [layout, moved, anchor, getViewport, setViewport]);
  return null;
}

/** After the set of drawn modules changes (hiding, collapsing, focusing), frame the new arrangement once it is laid out. */
function FitWhenAsked({ layout, refit }: { layout: CodebaseLayout; refit: MutableRefObject<boolean> }) {
  const { fitView } = useReactFlow();
  useLayoutEffect(() => {
    if (!refit.current) return;
    refit.current = false;
    // Don't blow a handful of nodes up to fill the screen.
    requestAnimationFrame(() => { void fitView({ duration: 200, maxZoom: 1 }); });
  }, [layout, refit, fitView]);
  return null;
}

/** Each time `request` changes, frame the nodes matching the search. */
function FrameMatches({ matches, request }: { matches?: ReadonlySet<string>; request: number }) {
  const { fitView } = useReactFlow();
  const latest = useRef(matches);
  useLayoutEffect(() => { latest.current = matches; });
  useEffect(() => {
    const ids = [...latest.current ?? []];
    if (request > 0 && ids.length > 0) void fitView({ nodes: ids.map(id => ({ id })), duration: 200, maxZoom: 1 });
  }, [request, fitView]);
  return null;
}

/** The project as a canvas of modules and import edges; a module opens into its functions and their static calls. */
export function CodebaseCanvas({ workspaceId }: { workspaceId?: string }) {
  const imports = useImportGraph(workspaceId);
  const calls = useStaticCalls(workspaceId);
  const index = useStaticIndex(workspaceId);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  // Session only: hiding resets when the app reloads.
  const [hidden, setHiddenNow] = useState<HiddenPaths>(NOTHING_HIDDEN);
  const refit = useRef(false);
  const setHidden = useCallback((next: HiddenPaths) => { refit.current = true; setHiddenNow(next); }, []);
  const [filesOpen, setFilesOpen] = useState(false);
  // Folders drawn as one node each; session only, like hiding.
  const [collapsed, setCollapsedNow] = useState<ReadonlySet<string>>(new Set());
  const [grouping, setGrouping] = useState(0);
  const [focus, setFocusNow] = useState<Focus>();
  const [edgeFilter, setEdgeFilter] = useState<EdgeFilter>(ALL_EDGES);
  const [hovered, setHovered] = useState<string>();
  const [query, setQuery] = useState("");
  // Bumped by Enter in the search box: frame the matching nodes.
  const [frameMatches, setFrameMatches] = useState(0);
  const setFocus = useCallback((next: Focus | undefined) => { refit.current = true; setFocusNow(next); }, []);
  const setCollapsed = useCallback((update: (previous: ReadonlySet<string>) => ReadonlySet<string>) => { refit.current = true; setCollapsedNow(update); }, []);
  const allModules = useMemo(() => imports.data?.modules.map(m => m.path) ?? [], [imports.data]);
  const history = useSymbolNavigation(s => s.history);
  const openSymbol = useSymbolNavigation(s => s.open);
  const showInspector = useLayoutStore(s => s.showInspector);
  const selectedId = history.at(-1);
  const visible = useMemo(() => imports.data && withoutHidden(imports.data, hidden), [imports.data, hidden]);
  const whole = useMemo(() => visible && calls.data && index.data
    ? projectCodebase(visible, calls.data, index.data.symbols, expanded, collapsed) : undefined, [visible, calls.data, index.data, expanded, collapsed]);
  const graph = useMemo(() => whole && focusGraph(whole, focus), [whole, focus]);
  // Focus only applies while its node is drawn (it may since have been hidden or folded away).
  const focused = focus && graph !== whole ? whole?.nodes.find(n => n.id === focus.id) : undefined;
  const [layout, setLayout] = useState<{ graph: typeof graph; positions?: CodebaseLayout; error?: string }>();
  useEffect(() => {
    if (!graph) return;
    let active = true;
    layoutCodebase(graph).then(
      positions => { if (active) setLayout({ graph, positions }); },
      error => { if (active) setLayout({ graph, error: error instanceof Error ? error.message : "Layout failed" }); },
    );
    return () => { active = false; };
  }, [graph]);
  // Keep showing the previous arrangement while the next one is computed, so the canvas never unmounts and loses its view.
  const drawn = layout?.positions ? layout.graph : undefined;
  const positions = layout?.positions;
  // Where the user dragged nodes; kept while modules open and close, cleared by "Reset layout".
  const [moved, setMoved] = useState<MovedNodes>(NO_MOVES);
  const anchor = useRef<{ id: string; at: Point }>(undefined);
  const toggle = useCallback((path: string) => setExpanded(previous => {
    const next = new Set(previous);
    if (next.has(path)) next.delete(path); else next.add(path);
    return next;
  }), []);
  // Opening a folder shows what is directly inside it, with its own subfolders still grouped.
  const expandFolder = useCallback((folder: string) => setCollapsed(previous => {
    const next = new Set(previous);
    next.delete(folder);
    for (const sub of foldersAtDepth((visible?.modules ?? []).map(m => m.path).filter(p => p.startsWith(`${folder}/`)), folder.split("/").length + 1)) next.add(sub);
    return next;
  }), [setCollapsed, visible]);
  const collapseFolder = useCallback((folder: string) => setCollapsed(previous =>
    new Set([...previous].filter(f => !f.startsWith(`${folder}/`)).concat(folder))), [setCollapsed]);
  const matches = useMemo(() => drawn && searchMatches(drawn, query, (visible?.modules ?? []).map(m => m.path), index.data?.symbols ?? []),
    [drawn, query, visible, index.data]);
  const nodes = useMemo<CodebaseFlowNode[]>(() => !drawn || !positions ? [] : drawn.nodes.flatMap((node): CodebaseFlowNode[] => {
    const box = positions.boxes.get(node.id);
    if (!box) return [];
    const position = moved.get(node.id) ?? { x: box.x, y: box.y };
    const common = { id: node.id, position, width: box.width, height: box.height, connectable: false,
      className: !matches ? undefined : matches.has(node.id) ? "codebase-match" : "codebase-dimmed" };
    if (node.kind === "folder") return [{ ...common, type: "folder" as const, data: { folder: node, onExpand: () => expandFolder(node.path), onFocus: () => setFocus({ id: node.id, depth: focus?.depth ?? 1 }), focused: node.id === focus?.id }, style: { width: box.width, height: box.height } }];
    const folder = node.kind === "module" ? parentFolder(node.path) : undefined;
    return node.kind === "module"
      ? [{ ...common, type: "module" as const, data: { module: node, onToggle: () => { anchor.current = { id: node.id, at: position }; toggle(node.path); }, onCollapseFolder: folder === undefined ? undefined : () => collapseFolder(folder), onFocus: () => setFocus({ id: node.id, depth: focus?.depth ?? 1 }), focused: node.id === focus?.id }, style: { width: box.width, height: box.height } }]
      : [{ ...common, type: "symbol" as const, parentId: node.parentId, extent: "parent" as const, data: { node, selected: node.id === selectedId } }];
  }), [drawn, positions, moved, selectedId, toggle, expandFolder, collapseFolder, focus, setFocus, matches]);
  const parentOf = useMemo(() => new Map((drawn?.nodes ?? []).flatMap(n => n.kind === "symbol" ? [[n.id, n.parentId] as const] : [])), [drawn]);
  // Hovering wins over the selected function, so moving the pointer around explores without clicking.
  const active = edgeFilter.onlyActive ? hovered ?? selectedId : undefined;
  const edges = useMemo<RoutedFlowEdge[]>(() => (drawn?.edges ?? []).map(edge => ({
    id: edge.id, type: "routed" as const, source: edge.source, target: edge.target, zIndex: 1,
    hidden: !edgeShown(edge, edgeFilter, active, parentOf),
    // A route is only valid while both ends (and the modules holding them) are where the layout put them.
    data: { route: [edge.source, edge.target].some(id => moved.has(id) || moved.has(parentOf.get(id) ?? "")) ? undefined : positions?.routes.get(edge.id) },
    // While searching, keep only edges that touch a match bright.
    className: `codebase-edge codebase-edge--${edge.kind}${matches && !matches.has(edge.source) && !matches.has(edge.target) ? " codebase-edge--dimmed" : ""}`,
    markerEnd: { type: MarkerType.ArrowClosed },
    label: edge.count > 1 ? `×${edge.count}` : undefined,
    ariaLabel: edge.kind === "import" ? `${edge.source} imports ${edge.target}${edge.count > 1 ? ` (${edge.count} imports)` : ""}` : `${edge.source} calls ${edge.target} (statically inferred)`,
  })), [drawn, positions, moved, parentOf, edgeFilter, active, matches]);

  if (!workspaceId) return <p>Open a workspace to see its codebase.</p>;
  const failed = imports.error ?? calls.error ?? index.error;
  if (failed) return <p role="alert" className="text-red-400">{failed.message}</p>;
  if (!graph) return <p role="status">Reading the codebase…</p>;
  if (allModules.length === 0) return <p>No Python modules found.</p>;
  const hiding = allModules.length - (visible?.modules.length ?? 0);
  let canvas: React.ReactNode;
  if (graph.nodes.length === 0) canvas = <p role="status">Every file is hidden. Tick some in the file list to show them.</p>;
  else if (layout && layout.graph === graph && layout.error) canvas = <p role="alert">Unable to arrange the codebase: {layout.error}</p>;
  else if (!positions) canvas = <p role="status">Arranging modules…</p>;
  else canvas = <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} fitView minZoom={0.1}
    nodesDraggable nodeDragThreshold={4} onNodesChange={changeset => { const changes = [...changeset]; setMoved(previous => applyMoves(previous, changes)); }} nodesConnectable={false} edgesReconnectable={false} deleteKeyCode={null}
    zoomOnDoubleClick={false} onlyRenderVisibleElements={nodes.length > 200}
    onNodeMouseEnter={edgeFilter.onlyActive ? (_, node) => setHovered(node.id) : undefined}
    onNodeMouseLeave={edgeFilter.onlyActive ? () => setHovered(undefined) : undefined}
    onNodeClick={(_, node) => {
      if (node.type === "symbol") { openSymbol(node.id); showInspector(); }
    }}>
    <ViewportTools moved={moved.size > 0} onResetLayout={() => setMoved(NO_MOVES)} />
    <FrameMatches matches={matches} request={frameMatches} />
    <KeepAnchored layout={positions} moved={moved} anchor={anchor} />
    <FitWhenAsked layout={positions} refit={refit} />
  </ReactFlow>;
  return <div className="flex h-full min-h-0 flex-col gap-2">
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <label className="flex items-center gap-1">
        <input type="search" aria-label="Search the canvas" placeholder="Search files and functions" value={query}
          className="w-48 rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-zinc-200"
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === "Enter") setFrameMatches(n => n + 1); if (event.key === "Escape") setQuery(""); }} />
        {matches && <span role="status" className="text-zinc-400">{matches.size} {matches.size === 1 ? "match" : "matches"}</span>}
      </label>
      <button type="button" aria-pressed={filesOpen} onClick={() => setFilesOpen(open => !open)}
        className={`rounded border px-2 py-0.5 ${filesOpen ? "border-blue-400 text-zinc-100" : "border-zinc-700 text-zinc-300 hover:bg-zinc-800"}`}>
        Files{hiding > 0 ? ` (${hiding} hidden)` : ""}
      </button>
      <label className="flex items-center gap-1 text-zinc-400">Group
        <select value={grouping} className="rounded border border-zinc-700 bg-zinc-900 px-1 py-0.5 text-zinc-200" onChange={event => {
          const depth = Number(event.target.value);
          setGrouping(depth);
          setCollapsed(() => depth === 0 ? new Set() : foldersAtDepth((visible?.modules ?? []).map(m => m.path), depth));
        }}>
          {GROUPINGS.map(([depth, label]) => <option key={depth} value={depth}>{label}</option>)}
        </select>
      </label>
      {focused && focus && <div role="group" aria-label="Focus" className="flex items-center gap-1 rounded border border-amber-400/60 px-2 py-0.5 text-zinc-200">
        Focus: <span className="max-w-48 truncate font-mono" title={focused.label}>{focused.label}</span>
        <span className="text-zinc-400">within</span>
        <button type="button" aria-label="Fewer hops" disabled={focus.depth <= 1} className="px-1 disabled:text-zinc-600" onClick={() => setFocus({ ...focus, depth: focus.depth - 1 })}>−</button>
        <span aria-label="Hops">{focus.depth}</span>
        <button type="button" aria-label="More hops" disabled={focus.depth >= MAX_FOCUS_DEPTH} className="px-1 disabled:text-zinc-600" onClick={() => setFocus({ ...focus, depth: focus.depth + 1 })}>+</button>
        <span className="text-zinc-400">{focus.depth === 1 ? "hop" : "hops"}</span>
        <button type="button" className="ml-1 text-blue-300 hover:underline" onClick={() => setFocus(undefined)}>Show all</button>
      </div>}
      <div role="group" aria-label="Edges" className="flex items-center gap-2 text-zinc-400">
        Edges:
        <label className="flex items-center gap-1"><input type="checkbox" checked={edgeFilter.imports} onChange={() => setEdgeFilter(f => ({ ...f, imports: !f.imports }))} /> Imports</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={edgeFilter.calls} onChange={() => setEdgeFilter(f => ({ ...f, calls: !f.calls }))} /> Calls</label>
        <label className="flex items-center gap-1" title="Only draw edges of the node under the pointer, or of the selected function">
          <input type="checkbox" checked={edgeFilter.onlyActive} onChange={() => { setHovered(undefined); setEdgeFilter(f => ({ ...f, onlyActive: !f.onlyActive })); }} /> Only hovered or selected
        </label>
      </div>
      <p className="text-zinc-400">Click a module to show its functions; ◎ focuses on it; Enter in search frames the matches. Dashed lines are imports; solid lines are calls found by reading the source.</p>
    </div>
    <div className="flex min-h-80 flex-1 gap-2">
      {filesOpen && <FileFilter modules={allModules} hidden={hidden} onChange={setHidden} />}
      <div className="min-h-0 min-w-0 flex-1" aria-label="Codebase canvas">{canvas}</div>
    </div>
  </div>;
}
