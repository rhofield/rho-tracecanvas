import { describe, expect, it } from "vitest";
import { createReplayState, replayReducer, type ReplayAction } from "./reducer";
import { buildTimeline, snapshotAt } from "./timeline";
import { treeFromEvents, type EventSpec } from "./testEvents";

const specs: EventSpec[] = [
  ["call", "test"],
  ["call", "load"], ["return", "load"],
  ["call", "parse"], ["exception", "parse"], ["unwind", "parse"],
  ["exception", "test"], ["return", "test"],
];
const timeline = () => buildTimeline(treeFromEvents(specs));
const ids = (set: ReadonlySet<string>) => [...set].sort();

describe("buildTimeline", () => {
  it("orders all events by sequence", () => {
    expect(timeline().events.map(e => `${e.type}:${e.invocationId}`)).toEqual(specs.map(([t, i]) => `${t}:${i}`));
  });

  it("rejects invalid checkpoint intervals", () => {
    expect(() => buildTimeline(treeFromEvents(specs), 0)).toThrow();
  });
});

describe("snapshotAt", () => {
  it("tracks lifecycle state from call, return, exception and unwind", () => {
    const t = timeline();
    expect(ids(snapshotAt(t, 0).activeInvocationIds)).toEqual([]);
    expect(ids(snapshotAt(t, 2).activeInvocationIds)).toEqual(["load", "test"]);
    expect(ids(snapshotAt(t, 3).completedInvocationIds)).toEqual(["load"]);
    const raised = snapshotAt(t, 5);
    expect(ids(raised.exceptionInvocationIds)).toEqual(["parse"]);
    expect(ids(raised.activeInvocationIds)).toEqual(["parse", "test"]);
    const unwound = snapshotAt(t, 6);
    expect(ids(unwound.failedInvocationIds)).toEqual(["parse"]);
    expect(ids(unwound.activeInvocationIds)).toEqual(["test"]);
    const end = snapshotAt(t, specs.length);
    expect(ids(end.activeInvocationIds)).toEqual([]);
    expect(ids(end.completedInvocationIds)).toEqual(["load", "test"]);
    expect(end.lastEvent?.type).toBe("return");
  });

  it("records applied call events for edge mapping", () => {
    const t = timeline();
    expect(snapshotAt(t, 4).calledEventIds).toEqual(new Set(["ev0:call:test", "ev1:call:load", "ev3:call:parse"]));
  });

  it("gives identical results with and without checkpoints", () => {
    const plain = buildTimeline(treeFromEvents(specs), 1000);
    const dense = buildTimeline(treeFromEvents(specs), 3);
    expect(dense.checkpoints).toHaveLength(3);
    for (let cursor = 0; cursor <= specs.length; cursor++) {
      expect(snapshotAt(dense, cursor)).toEqual(snapshotAt(plain, cursor));
    }
  });

  it("clamps out-of-range cursors", () => {
    const t = timeline();
    expect(snapshotAt(t, -5)).toEqual(snapshotAt(t, 0));
    expect(snapshotAt(t, 999)).toEqual(snapshotAt(t, specs.length));
  });

  it("finishes untraced generator calls where they are reached instead of leaving them running", () => {
    const tree = treeFromEvents([["call", "test"], ["call", "gen"], ["return", "test"]]);
    const call = tree.byId.get("gen")!.events[0];
    (call as { metadata?: object }).metadata = { unsupported: "generator" };
    const t = buildTimeline(tree);
    const reached = snapshotAt(t, 2);
    expect(ids(reached.activeInvocationIds)).toEqual(["test"]);
    expect(ids(reached.completedInvocationIds)).toEqual(["gen"]);
    expect(reached.calledEventIds.has(call.id)).toBe(true);
  });

  it("ignores repeated generator calls after completion", () => {
    const t = buildTimeline(treeFromEvents([["call", "gen"], ["return", "gen"], ["call", "gen"]]));
    expect(ids(snapshotAt(t, 3).activeInvocationIds)).toEqual([]);
  });
});

describe("replayReducer", () => {
  it("is deterministic for the same action sequence", () => {
    const actions: ReplayAction[] = [{ type: "stepForward" }, { type: "seek", cursor: 6 }, { type: "stepForward" }];
    const run = () => actions.reduce(replayReducer, createReplayState("run", timeline()));
    expect(run().cursor).toBe(7);
    expect(run().execution).toEqual(run().execution);
  });

  it("seeking backwards reconstructs earlier state without side effects", () => {
    const forward = replayReducer(createReplayState("run", timeline()), { type: "seek", cursor: specs.length });
    const back = replayReducer(forward, { type: "seek", cursor: 2 });
    expect(back.execution).toEqual(snapshotAt(back.timeline, 2));
  });

  it("does not step past the end and keeps identity when nothing changes", () => {
    const end = createReplayState("run", timeline(), specs.length);
    expect(replayReducer(end, { type: "stepForward" })).toBe(end);
  });

  it("restart returns to the beginning", () => {
    const state = replayReducer(createReplayState("run", timeline(), 4), { type: "restart" });
    expect(state.cursor).toBe(0);
    expect(state.execution.activeInvocationIds.size).toBe(0);
  });
});

describe("playback and stepping", () => {
  const start = () => createReplayState("run", timeline());
  const run = (state: ReturnType<typeof start>, ...actions: ReplayAction[]) => actions.reduce(replayReducer, state);

  it("ticks only while playing and pauses at the end", () => {
    expect(run(start(), { type: "tick" }).cursor).toBe(0);
    let state = run(start(), { type: "play" });
    for (let i = 0; i < 20; i++) state = replayReducer(state, { type: "tick" });
    expect(state.cursor).toBe(specs.length);
    expect(state.playing).toBe(false);
  });

  it("pause stops playback and play at the end restarts", () => {
    expect(run(start(), { type: "play" }, { type: "tick" }, { type: "pause" })).toMatchObject({ cursor: 1, playing: false });
    expect(run(createReplayState("run", timeline(), specs.length), { type: "play" })).toMatchObject({ cursor: 0, playing: true });
  });

  it("manual steps pause playback", () => {
    expect(run(start(), { type: "play" }, { type: "stepForward" })).toMatchObject({ cursor: 1, playing: false });
  });

  it("steps over a whole call, including a failing one", () => {
    const atLoad = run(start(), { type: "stepForward" });
    expect(run(atLoad, { type: "stepOver" }).cursor).toBe(3);
    expect(run(createReplayState("run", timeline(), 3), { type: "stepOver" }).cursor).toBe(6);
    expect(run(createReplayState("run", timeline(), 6), { type: "stepOver" }).cursor).toBe(7);
  });

  it("steps out of the current invocation", () => {
    expect(run(createReplayState("run", timeline(), 4), { type: "stepOut" }).cursor).toBe(6);
    expect(run(createReplayState("run", timeline(), 3), { type: "stepOut" }).cursor).toBe(specs.length);
    expect(run(start(), { type: "stepOut" }).cursor).toBe(1);
  });
});

describe("timeline jumps", () => {
  it("jumps to the next exception, wrapping around", () => {
    const first = replayReducer(createReplayState("run", timeline()), { type: "jumpToException" });
    expect(first.cursor).toBe(5);
    expect(first.execution.lastEvent?.type).toBe("exception");
    expect(replayReducer(first, { type: "jumpToException" }).cursor).toBe(7);
    expect(replayReducer(createReplayState("run", timeline(), 7), { type: "jumpToException" }).cursor).toBe(5);
  });

  it("jumps to completion and leaves traces without exceptions alone", () => {
    expect(replayReducer(createReplayState("run", timeline()), { type: "jumpToEnd" }).cursor).toBe(specs.length);
    const clean = createReplayState("run", buildTimeline(treeFromEvents([["call", "a"], ["return", "a"]])));
    expect(replayReducer(clean, { type: "jumpToException" })).toBe(clean);
  });
});

it("accepts only supported speeds and keeps the cursor", () => {
  const state = createReplayState("run", timeline(), 3);
  expect(replayReducer(state, { type: "setSpeed", speed: 2 })).toMatchObject({ speed: 2, cursor: 3 });
  expect(replayReducer(state, { type: "setSpeed", speed: 3 })).toBe(state);
  expect(replayReducer(state, { type: "setSpeed", speed: 1 })).toBe(state);
});

describe("reverse stepping", () => {
  const at = (cursor: number, type: ReplayAction["type"]) => replayReducer(createReplayState("run", timeline(), cursor), { type } as ReplayAction);

  it("steps back one event and stops at the start", () => {
    expect(at(4, "stepBackward").cursor).toBe(3);
    expect(at(0, "stepBackward").cursor).toBe(0);
  });

  it("steps back over a finished call, including one that unwound", () => {
    expect(at(3, "stepBackOver").cursor).toBe(1);
    expect(at(6, "stepBackOver").cursor).toBe(3);
    expect(at(5, "stepBackOver").cursor).toBe(4);
  });

  it("steps back out to before the current call", () => {
    expect(at(5, "stepBackOut").cursor).toBe(3);
    expect(at(3, "stepBackOut").cursor).toBe(0);
    expect(at(0, "stepBackOut").cursor).toBe(0);
  });

  it("reverse steps are exact inverses of forward state", () => {
    const back = at(6, "stepBackOver");
    expect(back.execution).toEqual(snapshotAt(back.timeline, 3));
  });
});
