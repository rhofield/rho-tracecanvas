import type { TraceEvent } from "@rho-tracecanvas/contracts";
import type { InvocationTree } from "../canvas/graph/invocationTree";

/** Execution state after applying a prefix of the recorded events. */
export interface ExecutionSnapshot {
  /** Invocations that have been called and not yet returned or unwound. */
  activeInvocationIds: ReadonlySet<string>;
  completedInvocationIds: ReadonlySet<string>;
  failedInvocationIds: ReadonlySet<string>;
  /** Invocations that observed an exception (raised or propagating), even if later handled. */
  exceptionInvocationIds: ReadonlySet<string>;
  /** Call events applied so far, used to map traversals onto graph edges. */
  calledEventIds: ReadonlySet<string>;
  /** The most recently applied event, if any. */
  lastEvent?: TraceEvent;
}

export interface ReplayTimeline {
  /** All recorded events in sequence order. Cursor `n` means events[0..n) were applied. */
  events: readonly TraceEvent[];
  /** Snapshots at cursor = index * checkpointInterval. */
  checkpoints: readonly ExecutionSnapshot[];
  checkpointInterval: number;
}

export const EMPTY_SNAPSHOT: ExecutionSnapshot = {
  activeInvocationIds: new Set(),
  completedInvocationIds: new Set(),
  failedInvocationIds: new Set(),
  exceptionInvocationIds: new Set(),
  calledEventIds: new Set(),
};

/**
 * Order every recorded event once, so replay never needs to run code again.
 * Ties on sequence (malformed traces) are broken by event id for determinism.
 */
export function buildTimeline(tree: InvocationTree, checkpointInterval = 256): ReplayTimeline {
  if (!Number.isInteger(checkpointInterval) || checkpointInterval < 1) throw new Error("checkpointInterval must be a positive integer");
  const events = [...tree.byId.values()].flatMap(node => node.events)
    .sort((a, b) => a.sequence - b.sequence || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const checkpoints: ExecutionSnapshot[] = [EMPTY_SNAPSHOT];
  let mutable = toMutable(EMPTY_SNAPSHOT);
  events.forEach((event, index) => {
    applyEvent(mutable, event);
    if ((index + 1) % checkpointInterval === 0) {
      checkpoints.push(freeze(mutable));
      mutable = toMutable(checkpoints[checkpoints.length - 1]);
    }
  });
  return { events, checkpoints, checkpointInterval };
}

/** Clamp a cursor into the timeline's valid range [0, events.length]. */
export function clampCursor(timeline: ReplayTimeline, cursor: number): number {
  if (Number.isNaN(cursor)) return 0;
  return Math.min(Math.max(Math.trunc(cursor), 0), timeline.events.length);
}

/** Reconstruct state at `cursor` from the closest preceding checkpoint. */
export function snapshotAt(timeline: ReplayTimeline, cursor: number): ExecutionSnapshot {
  const target = clampCursor(timeline, cursor);
  const checkpointIndex = Math.min(Math.floor(target / timeline.checkpointInterval), timeline.checkpoints.length - 1);
  const start = checkpointIndex * timeline.checkpointInterval;
  if (start === target) return timeline.checkpoints[checkpointIndex];
  const state = toMutable(timeline.checkpoints[checkpointIndex]);
  for (let i = start; i < target; i++) applyEvent(state, timeline.events[i]);
  return freeze(state);
}

interface MutableSnapshot {
  activeInvocationIds: Set<string>;
  completedInvocationIds: Set<string>;
  failedInvocationIds: Set<string>;
  exceptionInvocationIds: Set<string>;
  calledEventIds: Set<string>;
  lastEvent?: TraceEvent;
}

function applyEvent(state: MutableSnapshot, event: TraceEvent) {
  const id = event.invocationId;
  state.lastEvent = event;
  switch (event.type) {
    case "call":
      state.calledEventIds.add(event.id);
      // Generators and coroutines are recorded but not traced inside, so no return
      // ever follows their call: they finish where they are reached.
      if (event.metadata?.unsupported) {
        state.activeInvocationIds.delete(id);
        state.completedInvocationIds.add(id);
        break;
      }
      // Generator resumptions may repeat a call; only the first activates the invocation.
      if (!state.completedInvocationIds.has(id) && !state.failedInvocationIds.has(id)) state.activeInvocationIds.add(id);
      break;
    case "return":
      state.activeInvocationIds.delete(id);
      state.completedInvocationIds.add(id);
      break;
    case "exception":
      state.exceptionInvocationIds.add(id);
      break;
    case "unwind":
      state.activeInvocationIds.delete(id);
      state.failedInvocationIds.add(id);
      break;
    default:
      // line, branch, mutation, suspend and resume do not change invocation lifecycle.
      break;
  }
}

function toMutable(snapshot: ExecutionSnapshot): MutableSnapshot {
  return {
    activeInvocationIds: new Set(snapshot.activeInvocationIds),
    completedInvocationIds: new Set(snapshot.completedInvocationIds),
    failedInvocationIds: new Set(snapshot.failedInvocationIds),
    exceptionInvocationIds: new Set(snapshot.exceptionInvocationIds),
    calledEventIds: new Set(snapshot.calledEventIds),
    lastEvent: snapshot.lastEvent,
  };
}

function freeze(state: MutableSnapshot): ExecutionSnapshot {
  return { ...state };
}
