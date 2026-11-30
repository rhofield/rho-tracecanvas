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
export function ReplayPanel({ recording, graph, children }: { recording: Recording; graph: WorkflowGraph; children: (replay: GraphReplay) => ReactNode }) {
  const timeline = useMemo(() => buildTimeline(recording.tree), [recording]);
  const [state, dispatch] = useReplay(recording.run.id, timeline);
  const replay = useMemo(() => mapReplayToGraph(graph, recording.tree, state.execution), [graph, recording, state.execution]);
  return <>
    <ReplayControls state={state} dispatch={dispatch} run={recording.run} />
    {children(replay)}
  </>;
}
