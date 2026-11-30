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
  | { type: "stepOver" }
  | { type: "stepOut" }
  | { type: "stepBackward" }
  /** If the previous event finished a call, rewind to just before that whole call. */
  | { type: "stepBackOver" }
  /** Rewind to just before the current invocation was called. */
  | { type: "stepBackOut" }
  | { type: "play" }
  | { type: "pause" }
  /** Advance one event during playback; stops at the end. */
  | { type: "tick" }
  | { type: "restart" }
  /** Move to just after the next recorded exception, wrapping to the first. */
  | { type: "jumpToException" }
  | { type: "jumpToEnd" }
  | { type: "setSpeed"; speed: number };

export const REPLAY_SPEEDS = [0.25, 0.5, 1, 2, 4] as const;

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
      return pause(moveTo(state, state.cursor + 1));
    case "stepOver":
      return pause(moveTo(state, stepOverTarget(state)));
    case "stepOut":
      return pause(moveTo(state, stepOutTarget(state)));
    case "stepBackward":
      return pause(moveTo(state, state.cursor - 1));
    case "stepBackOver": {
      const previous = state.timeline.events[state.cursor - 1];
      const finished = previous && (previous.type === "return" || previous.type === "unwind");
      return pause(moveTo(state, finished ? beforeCall(state, previous.invocationId, state.cursor - 1) : state.cursor - 1));
    }
    case "stepBackOut": {
      const last = state.execution.lastEvent;
      if (!last) return state;
      const finished = last.type === "return" || last.type === "unwind";
      const current = finished ? last.parentInvocationId : last.invocationId;
      return pause(moveTo(state, current ? beforeCall(state, current, state.cursor - 1) : 0));
    }
    case "play":
      // Playing from the end starts over, like a media player.
      return { ...(atEnd(state) ? moveTo(state, 0) : state), playing: true };
    case "pause":
      return pause(state);
    case "tick": {
      if (!state.playing) return state;
      const next = moveTo(state, state.cursor + 1);
      return atEnd(next) ? pause(next) : next;
    }
    case "restart":
      return pause(moveTo(state, 0));
    case "jumpToException": {
      const { events } = state.timeline;
      const isException = (i: number) => events[i].type === "exception";
      let index = events.findIndex((_, i) => i >= state.cursor && isException(i));
      if (index < 0) index = events.findIndex((_, i) => isException(i));
      return index < 0 ? state : pause(moveTo(state, index + 1));
    }
    case "setSpeed": {
      const speed = REPLAY_SPEEDS.find(option => option === action.speed);
      return speed === undefined || speed === state.speed ? state : { ...state, speed };
    }
    case "jumpToEnd":
      return pause(moveTo(state, state.timeline.events.length));
  }
}

export const atEnd = (state: ReplayState) => state.cursor >= state.timeline.events.length;

function pause(state: ReplayState): ReplayState {
  return state.playing ? { ...state, playing: false } : state;
}

/** If the next event calls a function, skip past that whole call; otherwise step once. */
function stepOverTarget(state: ReplayState): number {
  const next = state.timeline.events[state.cursor];
  if (next?.type !== "call") return state.cursor + 1;
  return afterEnd(state, next.invocationId, state.cursor + 1);
}

/** Run until the invocation the cursor is currently inside finishes. */
function stepOutTarget(state: ReplayState): number {
  const last = state.execution.lastEvent;
  if (!last) return state.cursor + 1;
  const finished = last.type === "return" || last.type === "unwind";
  const current = finished ? last.parentInvocationId : last.invocationId;
  return current ? afterEnd(state, current, state.cursor) : state.timeline.events.length;
}

/** Cursor just after `invocationId`'s return or unwind, searching from `from`. */
function afterEnd(state: ReplayState, invocationId: string, from: number): number {
  const { events } = state.timeline;
  for (let i = from; i < events.length; i++) {
    const event = events[i];
    if (event.invocationId === invocationId && (event.type === "return" || event.type === "unwind")) return i + 1;
  }
  return events.length;
}

/** Cursor just before `invocationId`'s first call event, searching backwards from `from`. */
function beforeCall(state: ReplayState, invocationId: string, from: number): number {
  const { events } = state.timeline;
  let found = -1;
  for (let i = Math.min(from, events.length - 1); i >= 0; i--) {
    const event = events[i];
    if (event.invocationId === invocationId && event.type === "call") found = i;
  }
  return found < 0 ? 0 : found;
}

function moveTo(state: ReplayState, cursor: number): ReplayState {
  const at = clampCursor(state.timeline, cursor);
  if (at === state.cursor) return state;
  return { ...state, cursor: at, execution: snapshotAt(state.timeline, at) };
}
