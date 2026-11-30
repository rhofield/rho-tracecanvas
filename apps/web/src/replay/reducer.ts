import { clampCursor, snapshotAt, type ExecutionSnapshot, type ReplayTimeline } from "./timeline";

export interface ReplayState {
  runId: string;
  timeline: ReplayTimeline;
  /** Number of events applied: 0 is before the first event, events.length is the end. */
  cursor: number;
  playing: boolean;
  speed: number;
  execution: ExecutionSnapshot;
}

export type ReplayAction =
  | { type: "seek"; cursor: number }
  | { type: "stepForward" }
  | { type: "restart" };

export function createReplayState(runId: string, timeline: ReplayTimeline, cursor = 0): ReplayState {
  const at = clampCursor(timeline, cursor);
  return { runId, timeline, cursor: at, playing: false, speed: 1, execution: snapshotAt(timeline, at) };
}

/**
 * Deterministic replay state machine. The same timeline and action sequence
 * always yields the same state, and moving the cursor only re-reads recorded
 * events: application code is never executed again.
 */
export function replayReducer(state: ReplayState, action: ReplayAction): ReplayState {
  switch (action.type) {
    case "seek":
      return moveTo(state, action.cursor);
    case "stepForward":
      return moveTo(state, state.cursor + 1);
    case "restart":
      return { ...moveTo(state, 0), playing: false };
  }
}

function moveTo(state: ReplayState, cursor: number): ReplayState {
  const at = clampCursor(state.timeline, cursor);
  if (at === state.cursor) return state;
  return { ...state, cursor: at, execution: snapshotAt(state.timeline, at) };
}
