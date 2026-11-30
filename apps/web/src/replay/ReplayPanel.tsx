import { useMemo, type ReactNode } from "react";
import type { Recording } from "../canvas/recording";
import type { WorkflowGraph } from "../canvas/graph/projection";
import { mapReplayToGraph, type GraphReplay } from "./mapping";
import { ReplayControls } from "./ReplayControls";
import { buildTimeline } from "./timeline";
import { useReplay } from "./useReplay";

/**
 * Owns replay state for one recording. Mount it per recording (key it by
 * recording identity), so navigating scopes keeps the cursor.
 */
export function ReplayPanel({ recording, graph, onNavigate, children }: {
  recording: Recording;
  graph: WorkflowGraph;
  /** Open the workflow scope that shows the latest replayed call. */
  onNavigate?: (invocationId: string) => void;
  children: (replay: GraphReplay) => ReactNode;
}) {
  const timeline = useMemo(() => buildTimeline(recording.tree), [recording]);
  const [state, dispatch] = useReplay(recording.run.id, timeline);
  const replay = useMemo(() => mapReplayToGraph(graph, recording.tree, state.execution), [graph, recording, state.execution]);
  const last = state.execution.lastEvent && recording.tree.byId.get(state.execution.lastEvent.invocationId);
  // Offered only when the latest call is not drawn here: a call is drawn in its parent's workflow; a root has no parent, so show its own.
  const currentScope = last && (last.parent ?? last).invocation.id;
  return <>
    <div className="flex flex-wrap items-center gap-2">
      <ReplayControls state={state} dispatch={dispatch} run={recording.run} />
      {onNavigate && currentScope && !replay.currentInvocationDrawn && currentScope !== graph.rootInvocationId && <button type="button"
        className="rounded px-2 py-1 text-sm text-blue-300 hover:bg-zinc-800" onClick={() => onNavigate(currentScope)}>
        Go to current call: {last.symbol?.name ?? last.invocation.symbolId}
      </button>}
    </div>
    {children(replay)}
  </>;
}
