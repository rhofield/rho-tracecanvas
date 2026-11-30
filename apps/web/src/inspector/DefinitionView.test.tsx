import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Symbol as CodeSymbol } from "@rho-tracecanvas/contracts";
import { useSymbolNavigation } from "../stores/symbolNavigation";
import { DefinitionView } from "./DefinitionView";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const recorded: CodeSymbol = {
  id: "py:orders/pricing.py::total", revisionId: "working-tree", language: "python", name: "total",
  qualifiedName: "total", kind: "function", filePath: "orders/pricing.py", startLine: 3, endLine: 8,
};

function show(symbols: CodeSymbol[], symbol: CodeSymbol = recorded) {
  const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ symbols, failures: [] }) }));
  vi.stubGlobal("fetch", fetch);
  render(<QueryClientProvider client={new QueryClient()}><DefinitionView workspaceId="ws" symbol={symbol} /></QueryClientProvider>);
  return fetch;
}

it("shows the static signature, docstring and location", async () => {
  const fetch = show([{ ...recorded, signature: "def total(items: list[int]) -> int", docstring: "Add up items." }]);
  expect(await screen.findByText("def total(items: list[int]) -> int")).toBeTruthy();
  expect(screen.getByText("Add up items.")).toBeTruthy();
  expect(screen.getByText("orders/pricing.py:3–8")).toBeTruthy();
  expect(screen.queryByRole("note")).toBeNull();
  expect(fetch).toHaveBeenCalledWith("/api/workspaces/ws/symbols");
});

it("flags definitions that moved since recording", async () => {
  show([{ ...recorded, startLine: 10, endLine: 15 }]);
  expect((await screen.findByRole("note")).textContent).toBe("Moved since recording (was lines 3–8).");
  expect(screen.getByText("orders/pricing.py:10–15")).toBeTruthy();
});

it("flags definitions that no longer exist", async () => {
  show([]);
  expect((await screen.findByRole("note")).textContent).toBe("total is no longer defined in orders/pricing.py.");
});

it("opens the definition in the symbol browser", async () => {
  show([recorded]);
  fireEvent.click(await screen.findByText("Show callers and calls"));
  expect(useSymbolNavigation.getState().history).toEqual([recorded.id]);
});
