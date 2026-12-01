import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { Handle, MarkerType, Position, ReactFlow, useReactFlow, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useImportGraph, useStaticCalls } from "../../api/codebase";
import { useStaticIndex } from "../../api/symbols";
import { useSymbolNavigation } from "../../stores/symbolNavigation";
import { useLayoutStore } from "../../stores/layout";
import { ViewportTools } from "../ViewportTools";
import { projectCodebase, type ModuleGraphNode, type SymbolGraphNode } from "./codebaseGraph";
import { layoutCodebase, type CodebaseLayout } from "./layout";
import { RoutedEdge, type RoutedFlowEdge } from "../edges/RoutedEdge";
import { keepAnchored, type Point } from "../viewport/anchor";
import { applyMoves, type MovedNodes } from "../viewport/moves";
import { FileFilter } from "./FileFilter";
import { NOTHING_HIDDEN, withoutHidden, type HiddenPaths } from "./visibility";
import "./codebase.css";

type ModuleFlowNode = Node<{ module: ModuleGraphNode; onToggle: () => void }, "module">;
type SymbolFlowNode = Node<{ node: SymbolGraphNode; selected: boolean }, "symbol">;

function ModuleNode({ data }: { data: ModuleFlowNode["data"] }) {
  const { module } = data;
  return <div className={`codebase-module${module.expanded ? " codebase-module--open" : ""}`}>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <button type="button" className="codebase-module__title nodrag" aria-expanded={module.expanded} onClick={data.onToggle}
      title={module.expanded ? "Collapse module" : "Show functions and classes"}>
      <span aria-hidden="true">{module.expanded ? "▾" : "▸"}</span> {module.label}
    </button>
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

const nodeTypes = { module: ModuleNode, symbol: SymbolNode };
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
    requestAnimationFrame(() => { void fitView({ duration: 200 }); });
  }, [layout, refit, fitView]);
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
  const allModules = useMemo(() => imports.data?.modules.map(m => m.path) ?? [], [imports.data]);
  const history = useSymbolNavigation(s => s.history);
  const openSymbol = useSymbolNavigation(s => s.open);
  const showInspector = useLayoutStore(s => s.showInspector);
  const selectedId = history.at(-1);
  const graph = useMemo(() => imports.data && calls.data && index.data
    ? projectCodebase(withoutHidden(imports.data, hidden), calls.data, index.data.symbols, expanded) : undefined, [imports.data, calls.data, index.data, expanded, hidden]);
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
  const nodes = useMemo<(ModuleFlowNode | SymbolFlowNode)[]>(() => !drawn || !positions ? [] : drawn.nodes.flatMap((node): (ModuleFlowNode | SymbolFlowNode)[] => {
    const box = positions.boxes.get(node.id);
    if (!box) return [];
    const position = moved.get(node.id) ?? { x: box.x, y: box.y };
    const common = { id: node.id, position, width: box.width, height: box.height, connectable: false };
    return node.kind === "module"
      ? [{ ...common, type: "module" as const, data: { module: node, onToggle: () => { anchor.current = { id: node.id, at: position }; toggle(node.path); } }, style: { width: box.width, height: box.height } }]
      : [{ ...common, type: "symbol" as const, parentId: node.parentId, extent: "parent" as const, data: { node, selected: node.id === selectedId } }];
  }), [drawn, positions, moved, selectedId, toggle]);
  const parentOf = useMemo(() => new Map((drawn?.nodes ?? []).flatMap(n => n.kind === "symbol" ? [[n.id, n.parentId] as const] : [])), [drawn]);
  const edges = useMemo<RoutedFlowEdge[]>(() => (drawn?.edges ?? []).map(edge => ({
    id: edge.id, type: "routed" as const, source: edge.source, target: edge.target, zIndex: 1,
    // A route is only valid while both ends (and the modules holding them) are where the layout put them.
    data: { route: [edge.source, edge.target].some(id => moved.has(id) || moved.has(parentOf.get(id) ?? "")) ? undefined : positions?.routes.get(edge.id) },
    className: `codebase-edge codebase-edge--${edge.kind}`,
    markerEnd: { type: MarkerType.ArrowClosed },
    label: edge.kind === "call" && edge.count > 1 ? `×${edge.count}` : undefined,
    ariaLabel: edge.kind === "import" ? `${edge.source} imports ${edge.target}` : `${edge.source} calls ${edge.target} (statically inferred)`,
  })), [drawn, positions, moved, parentOf]);

  if (!workspaceId) return <p>Open a workspace to see its codebase.</p>;
  const failed = imports.error ?? calls.error ?? index.error;
  if (failed) return <p role="alert" className="text-red-400">{failed.message}</p>;
  if (!graph) return <p role="status">Reading the codebase…</p>;
  if (allModules.length === 0) return <p>No Python modules found.</p>;
  const hiding = allModules.length - graph.nodes.filter(n => n.kind === "module").length;
  let canvas: React.ReactNode;
  if (graph.nodes.length === 0) canvas = <p role="status">Every file is hidden. Tick some in the file list to show them.</p>;
  else if (layout && layout.graph === graph && layout.error) canvas = <p role="alert">Unable to arrange the codebase: {layout.error}</p>;
  else if (!positions) canvas = <p role="status">Arranging modules…</p>;
  else canvas = <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} fitView minZoom={0.1}
    nodesDraggable nodeDragThreshold={4} onNodesChange={changeset => { const changes = [...changeset]; setMoved(previous => applyMoves(previous, changes)); }} nodesConnectable={false} edgesReconnectable={false} deleteKeyCode={null}
    zoomOnDoubleClick={false} onlyRenderVisibleElements={nodes.length > 200}
    onNodeClick={(_, node) => {
      if (node.type === "symbol") { openSymbol(node.id); showInspector(); }
    }}>
    <ViewportTools moved={moved.size > 0} onResetLayout={() => setMoved(NO_MOVES)} />
    <KeepAnchored layout={positions} moved={moved} anchor={anchor} />
    <FitWhenAsked layout={positions} refit={refit} />
  </ReactFlow>;
  return <div className="flex h-full min-h-0 flex-col gap-2">
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <button type="button" aria-pressed={filesOpen} onClick={() => setFilesOpen(open => !open)}
        className={`rounded border px-2 py-0.5 ${filesOpen ? "border-blue-400 text-zinc-100" : "border-zinc-700 text-zinc-300 hover:bg-zinc-800"}`}>
        Files{hiding > 0 ? ` (${hiding} hidden)` : ""}
      </button>
      <p className="text-zinc-400">Click a module to show its functions. Dashed lines are imports; solid lines are calls found by reading the source.</p>
    </div>
    <div className="flex min-h-80 flex-1 gap-2">
      {filesOpen && <FileFilter modules={allModules} hidden={hidden} onChange={setHidden} />}
      <div className="min-h-0 min-w-0 flex-1" aria-label="Codebase canvas">{canvas}</div>
    </div>
  </div>;
}
