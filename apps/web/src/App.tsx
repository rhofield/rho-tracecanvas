import { RecordingCanvas } from "./canvas/RecordingCanvas";
import { WorkspaceExplorer } from "./explorer/WorkspaceExplorer";
import { useLayoutStore } from "./stores/layout";
import { NodeInspector } from "./inspector/NodeInspector";
import { SymbolDocsProvider } from "./analysis/SymbolDocs";
import { StaleSourceBanner } from "./analysis/StaleSourceBanner";
import { useEffect } from "react";
import { CodebaseCanvas } from "./canvas/codebase/CodebaseCanvas";
import { SymbolBrowser } from "./inspector/SymbolBrowser";
import { useActiveWorkspace } from "./api/workspaces";
import { useRunView } from "./stores/runs";

const VIEWS = [["replay", "Test replay"], ["codebase", "Codebase"]] as const;

function CanvasArea() {
  const view = useLayoutStore(s => s.canvasView);
  const setView = useLayoutStore(s => s.setCanvasView);
  const workspace = useActiveWorkspace();
  const openRunId = useRunView(s => s.openRunId);
  // Opening a recorded run always shows it.
  useEffect(() => { if (openRunId) setView("replay"); }, [openRunId, setView]);
  return <div className="flex h-full min-h-0 flex-col gap-3">
    <div role="tablist" aria-label="Canvas view" className="flex gap-1 border-b border-zinc-800 text-xs">
      {VIEWS.map(([name, label]) => <button key={name} type="button" role="tab" aria-selected={view === name} onClick={() => setView(name)}
        className={`px-2 py-1 ${view === name ? "border-b-2 border-blue-400 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"}`}>{label}</button>)}
    </div>
    {/* Both stay mounted so switching views keeps the loaded recording and replay position. */}
    {/* data-canvas-fullscreen: what the canvas fullscreen control enlarges, replay controls included. */}
    <div data-canvas-fullscreen className={view === "replay" ? "flex min-h-0 flex-1 flex-col" : "hidden"}><StaleSourceBanner /><SymbolDocsProvider><RecordingCanvas /></SymbolDocsProvider></div>
    {view === "codebase" && <div data-canvas-fullscreen className="min-h-0 flex-1"><CodebaseCanvas workspaceId={workspace?.id} /></div>}
  </div>;
}

function Inspector() {
  const view = useLayoutStore(s => s.canvasView);
  const workspace = useActiveWorkspace();
  if (view === "codebase") return workspace
    ? <SymbolBrowser workspaceId={workspace.id}><p className="text-xs text-zinc-500">Select a function or class on the canvas to see its source, callers and calls.</p></SymbolBrowser>
    : null;
  return <NodeInspector />;
}

function Panel({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex min-h-0 flex-col border-zinc-800">
      <h2 className="border-b border-zinc-800 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">
        {title}
      </h2>
      <div className="flex-1 overflow-auto p-3 text-sm text-zinc-300">{children}</div>
    </section>
  );
}

export function App() {
  const { inspectorOpen, toggleInspector } = useLayoutStore();

  return (
    <div className="dark flex h-screen flex-col bg-zinc-950 text-zinc-100">
      <header className="flex items-center justify-between border-b border-zinc-800 px-4 py-2">
        <h1 className="font-semibold">TraceCanvas</h1>
        <button
          type="button"
          onClick={toggleInspector}
          className="rounded px-2 py-1 text-sm text-zinc-300 hover:bg-zinc-800"
        >
          {inspectorOpen ? "Hide inspector" : "Show inspector"}
        </button>
      </header>
      <main
        className={`grid min-h-0 flex-1 ${inspectorOpen ? "grid-cols-[16rem_1fr_20rem]" : "grid-cols-[16rem_1fr]"}`}
      >
        <div className="border-r border-zinc-800">
          <Panel title="Explorer">
            <WorkspaceExplorer />
          </Panel>
        </div>
        <Panel title="Canvas"><CanvasArea /></Panel>
        {inspectorOpen && (
          <div className="border-l border-zinc-800">
            <Panel title="Inspector"><Inspector /></Panel>
          </div>
        )}
      </main>
    </div>
  );
}
