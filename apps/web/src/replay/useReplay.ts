import { useEffect, useReducer } from "react";
import { createReplayState, replayReducer, type ReplayState } from "./reducer";
import type { ReplayTimeline } from "./timeline";

/** Step-based timing: every event gets a visible interval, however fast it ran. */
export const BASE_STEP_MS = 600;

/** Replay state for one timeline, advanced on a timer while playing. */
export function useReplay(runId: string, timeline: ReplayTimeline) {
  const [state, dispatch] = useReducer(replayReducer, undefined, () => createReplayState(runId, timeline));
  useEffect(() => {
    if (!state.playing) return;
    const timer = setTimeout(() => dispatch({ type: "tick" }), BASE_STEP_MS / state.speed);
    return () => clearTimeout(timer);
  }, [state.playing, state.cursor, state.speed]);
  return [state, dispatch] as const;
}

export type ReplayDispatch = ReturnType<typeof useReplay>[1];
export type { ReplayState };
