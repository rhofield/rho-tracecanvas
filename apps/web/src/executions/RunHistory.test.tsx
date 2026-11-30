import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RunRecord } from "../api/runs";
import { useRunView } from "../stores/runs";
import { useTestSelection } from "../stores/tests";
import { TestExplorer } from "../explorer/TestExplorer";
import { RunHistory, useOpenFinishedRun } from "./RunHistory";
import { RecordingCanvas } from "../canvas/RecordingCanvas";
import { traceFromCalls } from "../canvas/graph/testTrace";

vi.mock("../canvas/WorkflowCanvas", () => ({
  WorkflowCanvas: ({ graph }: { graph: { nodes: { id: string; label: string }[] } }) => <ul>{graph.nodes.map(n => <li key={n.id}>{n.label}</li>)}</ul>,
}));

const run = (over: Partial<RunRecord>): RunRecord => ({
  id: "run-1", workspaceId: "w1", testId: "tests/test_cart.py::test_total", state: "passed",
  createdAt: 1_700_000_000, durationS: 1.25, hasTrace: true, traceBytes: 10, ...over,
});
const trace = traceFromCalls([{ id: "root", fn: "checkout" }]).map(l => JSON.stringify(l)).join("\n");

function serve(runs: () => RunRecord[]) {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => String(body) });
    if (url === "/api/runs" && init?.method === "POST") return json(run({ state: "queued", hasTrace: false }), 202);
    if (init?.method === "DELETE") return json(null, 204);
    if (url.startsWith("/api/runs/storage")) return json({ runs: 1, bytes: 2048, policy: { maxRunsPerWorkspace: 50, maxTotalMb: 1024, maxAgeDays: 30 } });
    if (url.startsWith("/api/runs?")) return json(runs());
    if (url.endsWith("/trace")) return json(trace);
    if (url.endsWith("/tests")) return json({ tests: [{ nodeId: "tests/test_cart.py::test_total", name: "test_total", filePath: "tests/test_cart.py", line: 1, markers: [] }] });
    return json(null, 404);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function Harness({ children }: { children: React.ReactNode }) { useOpenFinishedRun("w1"); return <>{children}</>; }

function renderWith(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><Harness>{ui}</Harness></QueryClientProvider>);
}

beforeEach(() => act(() => { useRunView.setState({ openRunId: undefined, awaitingRunId: undefined }); useTestSelection.getState().selectTest(undefined); }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("lists previous runs and opens one on the canvas", async () => {
  serve(() => [run({}), run({ id: "run-0", state: "failed", hasTrace: false, message: "AssertionError" })]);
  renderWith(<><RunHistory workspaceId="w1" /><RecordingCanvas /></>);
  expect(await screen.findByText("failed")).toBeTruthy();
  expect(screen.getByText("AssertionError")).toBeTruthy();
  const [opened, missing] = screen.getAllByRole("button", { name: "test_total" });
  expect((missing as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(opened);
  expect((await screen.findAllByText("checkout")).length).toBeGreaterThan(0);
});

it("records the selected test and opens it when it finishes", async () => {
  let state: RunRecord["state"] | undefined;
  const fetch = serve(() => state ? [run({ state, hasTrace: state === "passed" })] : []);
  renderWith(<><TestExplorer workspace={{ id: "w1", name: "shop", root: "/r", trusted: true }} /><RecordingCanvas /></>);
  fireEvent.click(await screen.findByRole("button", { name: "test_total" }));
  state = "running";
  fireEvent.click(screen.getByRole("button", { name: "Record selected test" }));
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/runs", expect.objectContaining({ method: "POST" })));
  expect(await screen.findByRole("button", { name: /Recording test_total/ })).toBeTruthy();
  state = "passed";
  expect((await screen.findAllByText("checkout", {}, { timeout: 3000 })).length).toBeGreaterThan(0);
  expect(useRunView.getState().openRunId).toBe("run-1");
});

it("cancels an active run from the explorer and from history", async () => {
  const fetch = serve(() => [run({ state: "running", hasTrace: false })]);
  useTestSelection.getState().selectTest("tests/test_cart.py::test_total");
  renderWith(<><TestExplorer workspace={{ id: "w1", name: "shop", root: "/r", trusted: true }} /><RunHistory workspaceId="w1" /></>);
  await vi.waitFor(() => expect(screen.getAllByRole("button", { name: "Cancel" })).toHaveLength(2));
  const [fromExplorer, fromHistory] = screen.getAllByRole("button", { name: "Cancel" });
  fireEvent.click(fromExplorer);
  fireEvent.click(fromHistory);
  await vi.waitFor(() => expect(fetch.mock.calls.filter(([url]) => url === "/api/runs/run-1/cancel")).toHaveLength(2));
});

it("deletes one recording or all of them after confirmation", async () => {
  const fetch = serve(() => [run({})]);
  const confirm = vi.fn(() => true);
  vi.stubGlobal("confirm", confirm);
  renderWith(<RunHistory workspaceId="w1" />);
  fireEvent.click(await screen.findByRole("button", { name: "Delete run of test_total" }));
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/runs/run-1", { method: "DELETE" }));
  confirm.mockReturnValueOnce(false);
  fireEvent.click(await screen.findByRole("button", { name: "Delete all recordings" }));
  expect(fetch.mock.calls.some(([url, init]) => url === "/api/runs?workspace_id=w1" && init?.method === "DELETE")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Delete all recordings" }));
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/runs?workspace_id=w1", { method: "DELETE" }));
  expect(screen.getByText(/Keeps the last 50 runs, 30 days, 1024 MB in total/)).toBeTruthy();
});
