import { expect, it } from "vitest";
import { projectWorkflow } from "../canvas/graph/projection";
import { mapReplayToGraph } from "./mapping";
import { buildTimeline, snapshotAt } from "./timeline";
import { treeFromEvents, type EventSpec } from "./testEvents";

const specs: EventSpec[] = [
  ["call", "test"],
  ["call", "load"], ["return", "load"],             // 1-2
  ["call", "parse"], ["call", "token"], ["exception", "token"], ["unwind", "token"], // 3-6
  ["exception", "parse"], ["unwind", "parse"],       // 7-8
  ["call", "load#2"], ["return", "load#2"],          // 9-10
  ["return", "test"],                                // 11
];
const tree = treeFromEvents(specs, { load: "site:L", "load#2": "site:L" });
const timeline = buildTimeline(tree);
const graph = projectWorkflow(tree, "test");
const at = (cursor: number) => mapReplayToGraph(graph, tree, snapshotAt(timeline, cursor));
const LOAD = "site:site:L", PARSE = "symbol:sym:parse";

it("starts with every node pending and no traversals", () => {
  const replay = at(0);
  expect([...replay.nodes.values()].every(n => n.state === "pending" && n.reached === 0)).toBe(true);
  expect(replay.traversedEdgeIds.size).toBe(0);
  expect(replay.currentNodeId).toBeUndefined();
});

it("activates and completes nodes in order", () => {
  expect(at(2).nodes.get(LOAD)).toEqual({ state: "active", exception: false, reached: 1 });
  expect(at(3).nodes.get(LOAD)?.state).toBe("completed");
  expect(at(3).nodes.get(PARSE)?.state).toBe("pending");
});

it("attributes nested events to the containing scope node", () => {
  const nested = at(6);
  expect(nested.currentNodeId).toBe(PARSE);
  expect(nested.nodes.get(PARSE)).toEqual({ state: "active", exception: false, reached: 1 });
});

it("marks exceptions and failed unwinds", () => {
  expect(at(8).nodes.get(PARSE)).toEqual({ state: "active", exception: true, reached: 1 });
  expect(at(9).nodes.get(PARSE)?.state).toBe("failed");
});

it("maps call transitions onto execution-order edges", () => {
  expect(at(3).traversedEdgeIds.size).toBe(0);
  expect(at(4).traversedEdgeIds).toEqual(new Set([`${LOAD}->${PARSE}`]));
  expect(at(4).latestEdgeId).toBe(`${LOAD}->${PARSE}`);
  const back = at(10);
  expect(back.traversedEdgeIds).toEqual(new Set([`${LOAD}->${PARSE}`, `${PARSE}->${LOAD}`]));
  expect(back.latestEdgeId).toBe(`${PARSE}->${LOAD}`);
  expect(back.nodes.get(LOAD)).toEqual({ state: "active", exception: false, reached: 2 });
});

it("maps the same snapshot onto a nested scope", () => {
  const nested = mapReplayToGraph(projectWorkflow(tree, "parse"), tree, snapshotAt(timeline, 7));
  expect(nested.nodes.get("symbol:sym:token")).toEqual({ state: "failed", exception: true, reached: 1 });
  expect(nested.currentNodeId).toBe("symbol:sym:token");
});

it("has no current node for events of the scope root itself", () => {
  expect(at(specs.length).currentNodeId).toBeUndefined();
});

it("lights up nested calls on a whole call tree and tracks the deepest drawn call", async () => {
  const { projectCallTree } = await import("../canvas/graph/projection");
  const full = projectCallTree(tree, "test");
  const replayAt = (cursor: number) => mapReplayToGraph(full, tree, snapshotAt(timeline, cursor));
  const token = full.nodes.find(n => n.symbolId === "sym:token")!;
  const parse = full.nodes.find(n => n.symbolId === "sym:parse")!;
  const nested = replayAt(5);
  expect(nested.currentNodeId).toBe(token.id);
  expect(nested.currentInvocationDrawn).toBe(true);
  expect(nested.nodes.get(token.id)?.state).toBe("active");
  expect(nested.nodes.get(parse.id)?.state).toBe("active");
  expect(nested.latestEdgeId).toBe(`${parse.id}->${token.id}`);
  expect(replayAt(10).latestEdgeId).toBe(full.edges.find(e => e.target.endsWith("site:L"))!.id);
});

it("reports when the latest call is only represented by an ancestor", () => {
  expect(at(5).currentInvocationDrawn).toBe(false);
  expect(at(3).currentInvocationDrawn).toBe(true);
});
