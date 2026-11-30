import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { parseRecording } from "../canvas/recording";
import { traceFromCalls } from "../canvas/graph/testTrace";
import { projectWorkflow } from "../canvas/graph/projection";
import { useInspectionStore } from "../stores/inspection";
import { ExceptionDetails } from "./ExceptionView";
import { NodeInspector } from "./NodeInspector";

afterEach(() => { cleanup(); useInspectionStore.setState({ recording: undefined, node: undefined }); });

const frame = (fn: string, line: number, project = true) => ({ filePath: project ? "orders/pricing.py" : "/usr/lib/python3.12/json.py", line, function: fn, project });
const error = (message: string | null) => ({
  type: "InvalidCode", kind: "exception", module: "orders.pricing", message,
  args: { type: "tuple", kind: "sequence", length: 1, items: [{ type: "str", value: "X" }] },
  traceback: [frame("apply", 10), frame("loads", 300, false), frame("parse", 42)], location: frame("parse", 42),
  cause: { type: "KeyError", message: "'X'" },
});

it("shows type, message, origin, cause and traceback", () => {
  render(<ExceptionDetails value={error("unknown code X")} />);
  expect(screen.getByText("orders.pricing.InvalidCode")).toBeTruthy();
  expect(screen.getByText(/: unknown code X/)).toBeTruthy();
  expect(screen.getByText(/Raised at/).textContent).toBe("Raised at orders/pricing.py:42 in parse");
  expect(screen.getByText(/Caused by/).textContent).toBe("Caused by KeyError: 'X'");
  const frames = within(screen.getByRole("list", { name: "Traceback" })).getAllByRole("listitem");
  expect(frames.map(f => f.textContent)).toEqual(["apply orders/pricing.py:10", "loads /usr/lib/python3.12/json.py:300", "parse orders/pricing.py:42"]);
  expect(frames[1].getAttribute("title")).toBe("Outside the project");
});

it("says when the message could not be captured safely", () => {
  render(<ExceptionDetails value={error(null)} />);
  expect(screen.getByText("(message not captured)")).toBeTruthy();
});

const snap = (id: string, value: unknown) =>
  ({ kind: "snapshot", snapshot: { id, type: "x", representation: "", encoding: "json", value, truncated: false, redacted: false } });
const event = (id: string, type: string, snapshotId: string) =>
  ({ kind: "event", event: { id, runId: "run", invocationId: "child", symbolId: "sym:work", sequence: 50 + id.length, timestampNs: "1", type, snapshotId } });

function inspect(status: string, extra: unknown[]) {
  const lines = traceFromCalls([{ id: "root", fn: "test" }, { id: "child", fn: "work", parent: "root" }]) as { invocation?: Record<string, unknown> }[];
  for (const line of lines) if (line.invocation?.id === "child") Object.assign(line.invocation, { status, ...(status === "raised" ? { exceptionSnapshotId: "boom" } : {}) });
  const recording = parseRecording([...lines, ...extra].map(line => JSON.stringify(line)).join("\n"));
  useInspectionStore.setState({ recording, node: projectWorkflow(recording.tree, "root").nodes.find(n => n.label === "work") });
  render(<QueryClientProvider client={new QueryClient()}><NodeInspector /></QueryClientProvider>);
}

it("shows the escaping exception instead of an output for raised calls", async () => {
  inspect("raised", [snap("boom", error("bad")), event("e1", "exception", "boom"), event("e22", "unwind", "boom")]);
  const section = screen.getByRole("region", { name: "Raised exception" });
  expect(await within(section).findByText(/: bad/)).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Output" })).toBeNull();
  expect(screen.queryByRole("region", { name: "Handled exceptions" })).toBeNull();
});

it("lists exceptions that were caught inside a call that returned", async () => {
  inspect("returned", [snap("caught", error("retrying")), event("e1", "exception", "caught"), event("e22", "exception", "caught")]);
  const section = screen.getByRole("region", { name: "Handled exceptions" });
  expect(await within(section).findAllByText(/: retrying/)).toHaveLength(1);
});
