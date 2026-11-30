import { RecordingCanvas } from "./canvas/RecordingCanvas";
import { WorkspaceExplorer } from "./explorer/WorkspaceExplorer";
import { useLayoutStore } from "./stores/layout";
import { NodeInspector } from "./inspector/NodeInspector";
import { SymbolDocsProvider } from "./analysis/SymbolDocs";
import { StaleSourceBanner } from "./analysis/StaleSourceBanner";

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
        <h1 className="font-semibold">Codeflow</h1>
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
        <Panel title="Canvas"><StaleSourceBanner /><SymbolDocsProvider><RecordingCanvas /></SymbolDocsProvider></Panel>
        {inspectorOpen && (
          <div className="border-l border-zinc-800">
            <Panel title="Inspector"><NodeInspector /></Panel>
          </div>
        )}
      </main>
    </div>
  );
}
