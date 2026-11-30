import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RecordingCanvas } from "./RecordingCanvas";
import { traceFromCalls } from "./graph/testTrace";
import type { WorkflowCanvasProps } from "./WorkflowCanvas";

vi.mock("./WorkflowCanvas", () => ({
  WorkflowCanvas: ({ graph, recordingId, onNodeSelect, onNodeDoubleClick }: WorkflowCanvasProps) => <div>
    <output aria-label="Recording identity">{recordingId}</output>
    {graph.nodes.map(node => <button key={node.id} onKeyDown={event => { if (event.key === "Enter") onNodeSelect?.(node); }} onDoubleClick={() => onNodeDoubleClick?.(node)}>{node.label}</button>)}
  </div>,
}));
afterEach(cleanup);
const lines = traceFromCalls([
  { id: "root", fn: "main" },
  { id: "first", fn: "step", parent: "root", callSite: "loop" },
  { id: "second", fn: "step", parent: "root", callSite: "loop" },
  { id: "nested", fn: "check", parent: "second" },
  { id: "other-root", fn: "other" },
]);
const upload = () => fireEvent.change(screen.getByLabelText(/Import recording/), {
  target: { files: [{ text: async () => lines.map(line => JSON.stringify(line)).join("\n") }] },
});

it("chooses a repeated invocation and returns by breadcrumb without changing recording identity", async () => {
  render(<RecordingCanvas />); upload();
  fireEvent.doubleClick(await screen.findByRole("button", { name: "step" }));
  expect(screen.getByRole("region", { name: "Choose invocation" })).toBeTruthy();
  const identity = screen.getByLabelText("Recording identity").textContent;
  fireEvent.click(screen.getByRole("button", { name: /second/ }));
  expect(await screen.findByRole("button", { name: "check" })).toBeTruthy();
  expect((screen.getByLabelText("Root invocation") as HTMLSelectElement).value).toBe("root");
  expect(screen.getByLabelText("Recording identity").textContent).toBe(identity);
  fireEvent.click(screen.getByRole("button", { name: "main" }));
  expect(await screen.findByRole("button", { name: "step" })).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Choose invocation" })).toBeNull();
});

it("offers a keyboard-accessible nested workflow action and resets scope on reimport", async () => {
  render(<RecordingCanvas />); upload();
  fireEvent.keyDown(await screen.findByRole("button", { name: "step" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("button", { name: /Open nested workflow/ }));
  fireEvent.click(screen.getByRole("button", { name: /second/ }));
  await screen.findByRole("button", { name: "check" });
  const identity = screen.getByLabelText("Recording identity").textContent;
  upload();
  expect(await screen.findByRole("button", { name: "step" })).toBeTruthy();
  expect(screen.getByLabelText("Recording identity").textContent).not.toBe(identity);
  expect(screen.queryByRole("region", { name: "Choose invocation" })).toBeNull();
});

it("keeps the replay cursor while navigating nested workflows", async () => {
  render(<RecordingCanvas />); upload();
  await screen.findByRole("button", { name: "step" });
  for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole("button", { name: "Step into" }));
  const position = () => screen.getByLabelText("Replay position").textContent;
  expect(position()).toMatch(/^Event 4 \//);
  fireEvent.click(screen.getByRole("button", { name: "Go to current call: check" }));
  expect(await screen.findByRole("button", { name: "check" })).toBeTruthy();
  expect(position()).toMatch(/^Event 4 \//);
  fireEvent.click(screen.getByRole("button", { name: "main" }));
  await screen.findByRole("button", { name: "step" });
  expect(position()).toMatch(/^Event 4 \//);
});
