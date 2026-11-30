import { useState } from "react";
import { useTrustWorkspace, type Workspace } from "../api/workspaces";
import { useRefreshTests, useTests } from "../api/tests";
import { useTestSelection } from "../stores/tests";
import { isActive, useCancelRun, useRuns, useStartRun } from "../api/runs";
import { useRunView } from "../stores/runs";
import { groupByFile, searchTests, testLabel } from "./testSearch";

function TrustPrompt({ workspace }: { workspace: Workspace }) {
  const trust = useTrustWorkspace();
  return <div className="flex flex-col gap-2 rounded border border-amber-700/60 bg-amber-950/30 p-2 text-xs">
    <p>Finding and recording tests imports and runs this project's code with your permissions. Only continue if you trust <span className="font-mono">{workspace.name}</span>.</p>
    <button type="button" disabled={trust.isPending} onClick={() => trust.mutate(workspace.id)}
      className="self-start rounded bg-amber-700 px-2 py-1 text-zinc-50 hover:bg-amber-600">Trust and find tests</button>
    {trust.isError && <p role="alert" className="text-red-400">{trust.error.message}</p>}
  </div>;
}

function RecordButton({ workspaceId, testId }: { workspaceId: string; testId: string }) {
  const start = useStartRun();
  const cancel = useCancelRun();
  const awaitRun = useRunView(s => s.awaitRun);
  const active = useRuns(workspaceId).data?.find(isActive);
  return <div className="flex flex-col gap-1 ">
    <div className="flex gap-1">
      <button type="button" disabled={start.isPending || Boolean(active)}
        onClick={() => start.mutate({ workspaceId, testId }, { onSuccess: run => awaitRun(run.id) })}
        className="min-w-0 flex-1 truncate rounded bg-blue-700 px-2 py-1 text-xs text-zinc-50 hover:bg-blue-600 disabled:bg-zinc-700">
        {active ? `Recording ${active.testId.split("::").at(-1)}…` : "Record selected test"}
      </button>
      {active && <button type="button" disabled={cancel.isPending} onClick={() => cancel.mutate(active.id)}
        className="rounded border border-zinc-600 px-2 py-1 text-xs text-zinc-200 hover:bg-zinc-800">Cancel</button>}
    </div>
    {cancel.isError && <p role="alert" className="text-xs text-red-400">{cancel.error.message}</p>}
    {start.isError && <p role="alert" className="text-xs text-red-400">{start.error.message}</p>}
  </div>;
}

/** Discover, search and select a workspace's pytest tests. */
export function TestExplorer({ workspace }: { workspace: Workspace }) {
  const trusted = Boolean(workspace.trusted);
  const tests = useTests(workspace.id, trusted);
  const refresh = useRefreshTests(workspace.id);
  const [query, setQuery] = useState("");
  const { selectedTestId, selectTest } = useTestSelection();
  if (!trusted) return <TrustPrompt workspace={workspace} />;
  const matches = tests.data ? searchTests(tests.data, query) : [];
  return <div className="flex flex-col gap-2">
    <div className="flex gap-1">
      <input type="search" aria-label="Search tests" placeholder="Filter by name, file or mark:slow" value={query}
        onChange={e => setQuery(e.target.value)}
        className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100" />
      <button type="button" title="Collect tests again" disabled={tests.isFetching} onClick={() => void refresh().catch(() => undefined)}
        className="rounded px-2 text-xs text-zinc-300 hover:bg-zinc-800">↻</button>
    </div>
    {tests.isFetching && <p role="status" className="text-xs text-zinc-500">Collecting tests…</p>}
    {tests.isError && <pre role="alert" className="max-h-48 overflow-auto whitespace-pre-wrap text-[11px] text-red-400">{tests.error.message}</pre>}
    {tests.data && <p className="text-[11px] text-zinc-500">{matches.length === tests.data.length ? `${tests.data.length} tests` : `${matches.length} of ${tests.data.length} tests`}</p>}
    {selectedTestId && tests.data?.some(t => t.nodeId === selectedTestId) && <RecordButton workspaceId={workspace.id} testId={selectedTestId} />}
    {tests.data && tests.data.length === 0 && <p className="text-xs text-zinc-500">pytest found no tests.</p>}
    <ul aria-label="Tests" className="flex flex-col gap-2">
      {groupByFile(matches).map(([file, group]) => <li key={file}>
        <p className="truncate text-[11px] text-zinc-500" title={file}>{file}</p>
        <ul>{group.map(test => <li key={test.nodeId}>
          <button type="button" aria-pressed={test.nodeId === selectedTestId} title={test.nodeId}
            onClick={() => selectTest(test.nodeId)}
            className={`flex w-full items-center gap-1 rounded px-1 py-0.5 text-left font-mono text-xs ${test.nodeId === selectedTestId ? "bg-blue-900/50 text-blue-100" : "text-zinc-200 hover:bg-zinc-800"}`}>
            <span className="truncate">{testLabel(test)}</span>
            {test.markers.length > 0 && <span className="ml-auto shrink-0 text-[10px] text-zinc-500">{test.markers.join(" ")}</span>}
          </button>
        </li>)}</ul>
      </li>)}
    </ul>
  </div>;
}
