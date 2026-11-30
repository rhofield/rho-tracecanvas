import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Symbol as CodeSymbol } from "@rho-tracecanvas/contracts";
import type { MonacoSourceProps } from "./MonacoSource";
import { SourceViewer } from "./SourceViewer";

vi.mock("./MonacoSource", () => ({
  default: (props: MonacoSourceProps) => <pre data-testid="editor">{JSON.stringify(props)}</pre>,
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const symbol: CodeSymbol = {
  id: "s", revisionId: "r", language: "python", name: "total", qualifiedName: "total", kind: "function",
  filePath: "orders/pricing.py", startLine: 3, endLine: 8,
};

function show(response: { ok: boolean; status: number; body?: unknown }, markLine?: number) {
  const fetch = vi.fn(async () => ({ ok: response.ok, status: response.status, json: async () => response.body }));
  vi.stubGlobal("fetch", fetch);
  render(<QueryClientProvider client={new QueryClient()}><SourceViewer workspaceId="ws 1" symbol={symbol} markLine={markLine} /></QueryClientProvider>);
  return fetch;
}

it("loads the symbol's file from the workspace and highlights its lines", async () => {
  const fetch = show({ ok: true, status: 200, body: { path: "orders/pricing.py", content: "x = 1\n" } }, 5);
  const editor = await screen.findByTestId("editor");
  expect(JSON.parse(editor.textContent!)).toEqual({ path: "orders/pricing.py", content: "x = 1\n", startLine: 3, endLine: 8, markLine: 5 });
  expect(fetch).toHaveBeenCalledWith("/api/workspaces/ws%201/source?path=orders%2Fpricing.py");
  expect(screen.getByText("orders/pricing.py:3–8")).toBeTruthy();
});

it("ignores marks outside the symbol", async () => {
  show({ ok: true, status: 200, body: { path: "p", content: "" } }, 99);
  expect(JSON.parse((await screen.findByTestId("editor")).textContent!).markLine).toBeUndefined();
});

it("explains files the workspace cannot serve", async () => {
  show({ ok: false, status: 404 });
  expect((await screen.findByRole("alert")).textContent).toBe("orders/pricing.py is not available in this workspace.");
});

it("needs a symbol and a workspace", () => {
  render(<QueryClientProvider client={new QueryClient()}><SourceViewer symbol={symbol} /></QueryClientProvider>);
  expect(screen.getByText("Open the workspace to view its source.")).toBeTruthy();
  cleanup();
  render(<QueryClientProvider client={new QueryClient()}><SourceViewer workspaceId="w" /></QueryClientProvider>);
  expect(screen.getByText("No source location was recorded.")).toBeTruthy();
});

it("notes when the file changed since the recording", async () => {
  const { useInspectionStore } = await import("../stores/inspection");
  useInspectionStore.getState().setRecording({ run: { id: "run", metadata: { sources: { "orders/pricing.py": "old" } } }, sources: new Map() } as never);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () =>
    url.endsWith("/files") ? [{ path: "orders/pricing.py", size: 1, sha256: "new" }]
      : url === "/api/workspaces" ? [{ id: "ws 1", name: "w", root: "/w" }] : { path: "orders/pricing.py", content: "" } })));
  render(<QueryClientProvider client={new QueryClient()}><SourceViewer workspaceId="ws 1" symbol={symbol} /></QueryClientProvider>);
  expect((await screen.findByRole("note")).textContent).toBe("This file changed since the recording; showing the current version.");
  useInspectionStore.getState().setRecording(undefined);
});

it("shows the recorded version of a changed file and can switch to the current one", async () => {
  const { useInspectionStore } = await import("../stores/inspection");
  const sources = new Map([["orders/pricing.py", { kind: "source", path: "orders/pricing.py", sha256: "old", content: "recorded = 1\n" }]]);
  useInspectionStore.getState().setRecording({ run: { id: "run", metadata: { sources: { "orders/pricing.py": "old" } } }, sources } as never);
  const fetch = vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () =>
    url.endsWith("/files") ? [{ path: "orders/pricing.py", size: 1, sha256: "new" }]
      : url === "/api/workspaces" ? [{ id: "ws 1", name: "w", root: "/w" }] : { path: "orders/pricing.py", content: "current = 2\n" } }));
  vi.stubGlobal("fetch", fetch);
  render(<QueryClientProvider client={new QueryClient()}><SourceViewer workspaceId="ws 1" symbol={symbol} markLine={5} /></QueryClientProvider>);

  expect(JSON.parse((await screen.findByTestId("editor")).textContent!)).toMatchObject({ content: "recorded = 1\n", markLine: 5 });
  expect((await screen.findByRole("note")).textContent).toContain("Showing the version recorded with this run");
  expect(fetch).not.toHaveBeenCalledWith("/api/workspaces/ws%201/source?path=orders%2Fpricing.py");
  fireEvent.click(screen.getByText("Show current version"));
  expect(JSON.parse((await screen.findByText(/current = 2/)).textContent!).content).toBe("current = 2\n");
  fireEvent.click(screen.getByText("Show recorded version"));
  expect(JSON.parse((await screen.findByTestId("editor")).textContent!).content).toBe("recorded = 1\n");
  useInspectionStore.getState().setRecording(undefined);
});
