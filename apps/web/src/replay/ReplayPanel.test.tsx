import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { projectWorkflow } from "../canvas/graph/projection";
import type { Recording } from "../canvas/recording";
import { TraceSnapshotSource } from "../inspector/snapshots";
import { ReplayPanel } from "./ReplayPanel";
import { treeFromEvents } from "./testEvents";
import { BASE_STEP_MS } from "./useReplay";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const tree = treeFromEvents([["call", "test"], ["call", "a"], ["return", "a"], ["call", "b"], ["return", "b"], ["return", "test"]]);
const recording: Recording = { run: { id: "run", testId: "t", workspaceId: "w", startTimeNs: "0", status: "passed" }, tree, snapshots: new TraceSnapshotSource("test"), sources: new Map() };
const graph = projectWorkflow(tree, "test");
const renderPanel = () => render(<ReplayPanel recording={recording} graph={graph}>{replay =>
  <ul>{graph.nodes.map(node => <li key={node.id}>{node.label.replace("sym:", "")}:{replay.nodes.get(node.id)?.state}</li>)}</ul>}</ReplayPanel>);
const position = () => screen.getByLabelText("Replay position").textContent;
const advance = (steps: number) => { for (let i = 0; i < steps; i++) act(() => { vi.advanceTimersByTime(BASE_STEP_MS); }); };
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("plays events on a step-based timer and stops with the test result", () => {
  renderPanel();
  expect(screen.getByText("a:pending")).toBeTruthy();
  click("Play");
  advance(2);
  expect(position()).toMatch(/^Event 2 \/ 6/);
  expect(screen.getByText("a:active")).toBeTruthy();
  advance(10);
  expect(position()).toMatch(/^Event 6 \/ 6/);
  expect(screen.getByLabelText("Test result").textContent).toBe("Finished: passed");
  expect(screen.getByRole("button", { name: "Replay" })).toBeTruthy();
});

it("pauses playback", () => {
  renderPanel();
  click("Play");
  advance(1);
  click("Pause");
  advance(5);
  expect(position()).toMatch(/^Event 1 \//);
});

it("steps into, over and out", () => {
  renderPanel();
  click("Step into");
  expect(position()).toBe("Event 1 / 6 · call");
  click("Step over");
  expect(position()).toBe("Event 3 / 6 · return");
  expect(screen.getByText("a:completed")).toBeTruthy();
  click("Step out");
  expect(position()).toBe("Event 6 / 6 · return");
  click("Restart");
  expect(position()).toBe("Event 0 / 6");
});

it("scrubs the timeline backwards and forwards without replaying code", () => {
  renderPanel();
  fireEvent.change(screen.getByRole("slider", { name: "Replay timeline" }), { target: { value: "4" } });
  expect(position()).toBe("Event 4 / 6 · call");
  expect(screen.getByText("a:completed")).toBeTruthy();
  expect(screen.getByText("b:active")).toBeTruthy();
  fireEvent.change(screen.getByRole("slider", { name: "Replay timeline" }), { target: { value: "1" } });
  expect(screen.getByText("a:pending")).toBeTruthy();
  click("Jump to end");
  expect(screen.getByLabelText("Test result")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Next exception" }) as HTMLButtonElement).disabled).toBe(true);
});

it("changes playback speed while playing", () => {
  renderPanel();
  fireEvent.change(screen.getByLabelText("Speed"), { target: { value: "4" } });
  click("Play");
  for (let i = 0; i < 4; i++) act(() => { vi.advanceTimersByTime(BASE_STEP_MS / 4); });
  expect(position()).toMatch(/^Event 4 \//);
  fireEvent.change(screen.getByLabelText("Speed"), { target: { value: "0.25" } });
  act(() => { vi.advanceTimersByTime(BASE_STEP_MS * 3); });
  expect(position()).toMatch(/^Event 4 \//);
  act(() => { vi.advanceTimersByTime(BASE_STEP_MS); });
  expect(position()).toMatch(/^Event 5 \//);
});

it("rewinds with reverse step controls", () => {
  renderPanel();
  click("Jump to end");
  click("Step back");
  expect(position()).toBe("Event 5 / 6 · return");
  click("Back over");
  expect(position()).toBe("Event 3 / 6 · return");
  expect(screen.getByText("b:pending")).toBeTruthy();
  click("Back out");
  expect(position()).toBe("Event 0 / 6");
});

it("keeps the cursor when the scope changes and offers to follow nested execution", () => {
  const nestedTree = treeFromEvents([["call", "test"], ["call", "outer"], ["call", "inner"], ["return", "inner"], ["return", "outer"], ["return", "test"]]);
  const nestedRecording: Recording = { ...recording, tree: nestedTree };
  const navigate = vi.fn();
  const panel = (scope: string) => <ReplayPanel recording={nestedRecording} graph={projectWorkflow(nestedTree, scope)} onNavigate={navigate}>{replay =>
    <ul>{[...replay.nodes].map(([id, node]) => <li key={id}>{id.replace("symbol:sym:", "")}:{node.state}</li>)}</ul>}</ReplayPanel>;
  const view = render(panel("test"));
  fireEvent.change(screen.getByRole("slider", { name: "Replay timeline" }), { target: { value: "3" } });
  expect(screen.getByText("outer:active")).toBeTruthy();
  click("Go to current call: sym:inner");
  expect(navigate).toHaveBeenCalledWith("outer");
  view.rerender(panel("outer"));
  expect(position()).toBe("Event 3 / 6 · call");
  expect(screen.getByText("inner:active")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Go to current call/ })).toBeNull();
  click("Step into");
  expect(screen.getByText("inner:completed")).toBeTruthy();
  view.rerender(panel("test"));
  expect(position()).toBe("Event 4 / 6 · return");
  expect(screen.getByText("outer:active")).toBeTruthy();
});
