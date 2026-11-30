import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useActiveWorkspaceId } from "../api/workspaces";
import { useSymbolNavigation } from "../stores/symbolNavigation";
import { WorkspaceExplorer } from "./WorkspaceExplorer";

vi.mock("../inspector/SourceViewer", () => ({ SourceViewer: () => null }));

const shop = { id: "w1", name: "shop", root: "/repos/shop" };
const other = { id: "w2", name: "other", root: "/repos/other" };
const symbols = [
  { id: "py:shop/cart.py::<module>@1", revisionId: "r", language: "python", name: "<module>", qualifiedName: "<module>", kind: "module", filePath: "shop/cart.py", startLine: 1, endLine: 9 },
  { id: "py:shop/cart.py::total", revisionId: "r", language: "python", name: "total", qualifiedName: "total", kind: "function", filePath: "shop/cart.py", startLine: 2, endLine: 3, parentSymbolId: "py:shop/cart.py::<module>@1" },
];

function serve(workspaces: unknown[], opened?: unknown) {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (url === "/api/workspaces" && init?.method === "POST") {
      if (!opened) return json({ detail: "Not a directory: /nope" }, 400);
      workspaces.push(opened);
      return json(opened, 201);
    }
    if (url === "/api/workspaces") return json([...workspaces]);
    if (url.endsWith("/symbols")) return json({ symbols, failures: [] });
    return json({ symbol: symbols[1], callers: [], callees: [] });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function renderExplorer() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><WorkspaceExplorer /></QueryClientProvider>);
}

beforeEach(() => act(() => { useActiveWorkspaceId.getState().choose(undefined); useSymbolNavigation.getState().close(); }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("browses modules down to a function and opens it", async () => {
  serve([shop]);
  renderExplorer();
  fireEvent.click(await screen.findByRole("tab", { name: "files" }));
  expect((await screen.findByRole("button", { name: /shop\// })).getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: /cart\.py/ }));
  fireEvent.click(screen.getByRole("button", { name: /total/ }));
  expect(useSymbolNavigation.getState().history).toEqual(["py:shop/cart.py::total"]);
});

it("opens another folder and switches to it", async () => {
  const fetch = serve([shop], other);
  renderExplorer();
  fireEvent.change(await screen.findByLabelText("Folder path"), { target: { value: "/repos/other" } });
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  const picker = await screen.findByRole("combobox", { name: "Workspace" });
  expect((picker as HTMLSelectElement).value).toBe("w2");
  expect(fetch).toHaveBeenCalledWith("/api/workspaces", expect.objectContaining({ body: JSON.stringify({ path: "/repos/other" }) }));
  fireEvent.change(picker, { target: { value: "w1" } });
  expect(screen.getByText("/repos/shop")).toBeTruthy();
});

it("reports a folder that cannot be opened", async () => {
  serve([shop]);
  renderExplorer();
  fireEvent.change(await screen.findByLabelText("Folder path"), { target: { value: "/nope" } });
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  expect((await screen.findByRole("alert")).textContent).toContain("Not a directory");
});
