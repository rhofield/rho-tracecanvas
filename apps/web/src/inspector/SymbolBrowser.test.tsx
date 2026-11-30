import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Symbol as CodeSymbol } from "@rho-tracecanvas/contracts";
import { useSymbolNavigation } from "../stores/symbolNavigation";
import { searchSymbols, SymbolBrowser } from "./SymbolBrowser";

vi.mock("./SourceViewer", () => ({ SourceViewer: ({ symbol }: { symbol: CodeSymbol }) => <p>source of {symbol.id}</p> }));

const sym = (qualifiedName: string, filePath = "m.py", startLine = 1): CodeSymbol => ({
  id: `py:${filePath}::${qualifiedName}`, revisionId: "working-tree", language: "python", name: qualifiedName.split(".").at(-1)!,
  qualifiedName, kind: "function", filePath, startLine, endLine: startLine + 1,
});
const total = sym("total", "shop/pricing.py", 3);
const checkout = sym("checkout", "shop/checkout.py", 5);
const symbols = [{ ...sym("<module>"), kind: "module" as const }, total, checkout, sym("Cart.subtotal", "shop/cart.py")];

beforeEach(() => act(() => useSymbolNavigation.getState().close()));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("searches definitions by name, prefix matches first, skipping modules", () => {
  expect(searchSymbols(symbols, "TOT").map(s => s.qualifiedName)).toEqual(["total", "Cart.subtotal"]);
  expect(searchSymbols(symbols, "module")).toEqual([]);
  expect(searchSymbols(symbols, " ")).toEqual([]);
  expect(searchSymbols(symbols, "t", 1)).toHaveLength(1);
});

it("opens a symbol, walks to a caller and back", async () => {
  const fetch = vi.fn(async (url: string) => {
    const body = url.endsWith("/symbols") ? { symbols, failures: [] }
      : url.includes(encodeURIComponent(total.id))
        ? { symbol: { ...total, signature: "def total(items)", docstring: "Sum." }, callers: [{ symbol: checkout, filePath: "shop/checkout.py", line: 7 }], callees: [] }
        : { symbol: checkout, callers: [], callees: [{ symbol: total, filePath: "shop/checkout.py", line: 7 }] };
    return { ok: true, status: 200, json: async () => body };
  });
  vi.stubGlobal("fetch", fetch);
  render(<QueryClientProvider client={new QueryClient()}><SymbolBrowser workspaceId="ws" /></QueryClientProvider>);

  fireEvent.change(screen.getByRole("searchbox", { name: "Search symbols" }), { target: { value: "tot" } });
  fireEvent.click(await screen.findByText("total"));

  expect(await screen.findByText("def total(items)")).toBeTruthy();
  expect(screen.getByText("Sum.")).toBeTruthy();
  expect(screen.getByText(`source of ${total.id}`)).toBeTruthy();
  expect(screen.getByRole("region", { name: "Calls" }).textContent).toContain("None found statically.");
  const callers = screen.getByRole("region", { name: "Called by" });
  expect(callers.textContent).toContain("shop/checkout.py:7");

  fireEvent.click(screen.getByText("checkout"));
  expect(await screen.findByText(`source of ${checkout.id}`)).toBeTruthy();
  fireEvent.click(screen.getByText("← Back"));
  expect(await screen.findByText("def total(items)")).toBeTruthy();
  fireEvent.click(screen.getByText("← Search"));
  expect(screen.getByRole("searchbox")).toBeTruthy();
  expect(fetch).toHaveBeenCalledWith(`/api/workspaces/ws/navigation?symbol=${encodeURIComponent(total.id)}`);
});

it("explains symbols missing from the current source", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
  act(() => useSymbolNavigation.getState().open("py:gone.py::x"));
  render(<QueryClientProvider client={new QueryClient()}><SymbolBrowser workspaceId="ws" /></QueryClientProvider>);
  expect((await screen.findByRole("alert")).textContent).toBe("This symbol is not defined in the current source.");
});
