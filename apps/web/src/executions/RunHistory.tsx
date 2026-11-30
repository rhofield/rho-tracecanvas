import { useEffect } from "react";
import { isActive, useCancelRun, useRuns, type RunRecord, type RunState } from "../api/runs";
import { useRunView } from "../stores/runs";

const STATE_STYLE: Record<RunState, string> = {
  queued: "text-zinc-400", running: "text-amber-300", passed: "text-emerald-400", failed: "text-red-400",
  error: "text-red-400", skipped: "text-zinc-400", not_run: "text-zinc-400", timeout: "text-orange-400", cancelled: "text-zinc-400",
};

function when(run: RunRecord): string {
  return new Date(run.createdAt * 1000).toLocaleString(undefined, { dateStyle: "short", timeStyle: "medium" });
}

function RunRow({ run, open }: { run: RunRecord; open: boolean }) {
  const openRun = useRunView(s => s.openRun);
  const cancel = useCancelRun();
  const label = run.testId.split("::").slice(1).join("::") || run.testId;
  return <li className={`rounded px-1 py-1 ${open ? "bg-blue-900/40" : ""}`}>
    <div className="flex items-center gap-2 text-xs">
      <span className={`shrink-0 font-semibold ${STATE_STYLE[run.state]}`}>{run.state.replace("_", " ")}</span>
      <button type="button" disabled={!run.hasTrace} onClick={() => openRun(run.id)} title={run.testId}
        className="min-w-0 truncate text-left font-mono text-zinc-200 hover:underline disabled:text-zinc-500 disabled:no-underline">{label}</button>
      {isActive(run) && <button type="button" disabled={cancel.isPending} onClick={() => cancel.mutate(run.id)}
        className="ml-auto shrink-0 rounded px-1 text-zinc-300 hover:bg-zinc-800">Cancel</button>}
    </div>
    <p className="text-[11px] text-zinc-500">{when(run)}{run.durationS != null && ` · ${run.durationS.toFixed(1)} s`}</p>
    {run.message && !isActive(run) && <details className="text-[11px] text-zinc-400"><summary>Output</summary>
      <pre className="max-h-40 overflow-auto whitespace-pre-wrap">{run.message}</pre></details>}
  </li>;
}

/** Opens a run started from the test explorer on the canvas once it has finished recording. */
export function useOpenFinishedRun(workspaceId: string | undefined) {
  const runs = useRuns(workspaceId);
  const { awaitingRunId, openRun, awaitRun } = useRunView();
  const awaited = runs.data?.find(r => r.id === awaitingRunId);
  useEffect(() => {
    if (!awaited || isActive(awaited)) return;
    awaitRun(undefined);
    if (awaited.hasTrace) openRun(awaited.id);
  }, [awaited, awaitRun, openRun]);
}

/** Previous recordings of the workspace, newest first. */
export function RunHistory({ workspaceId }: { workspaceId: string }) {
  const runs = useRuns(workspaceId);
  const openRunId = useRunView(s => s.openRunId);
  if (runs.isPending) return <p role="status" className="text-xs text-zinc-500">Loading history…</p>;
  if (runs.isError) return <p role="alert" className="text-xs text-red-400">{runs.error.message}</p>;
  if (runs.data.length === 0) return <p className="text-xs text-zinc-500">No recordings yet. Select a test and record it.</p>;
  return <ul aria-label="Run history" className="flex flex-col gap-1">
    {runs.data.map(run => <RunRow key={run.id} run={run} open={run.id === openRunId} />)}
  </ul>;
}
