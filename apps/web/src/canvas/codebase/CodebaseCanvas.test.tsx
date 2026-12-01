import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CodebaseCanvas } from "./CodebaseCanvas";
import { useSymbolNavigation } from "../../stores/symbolNavigation";

const viewport = vi.hoisted(() => ({ setViewport: vi.fn(), fitView: vi.fn() }));
// fitView resolves in React Flow; keep the mock awaitable.
viewport.fitView.mockResolvedValue(true);
vi.mock("@xyflow/react", async () => {
  const actual = await vi.importActual<typeof import("@xyflow/react")>("@xyflow/react");
  type Handler = (e: unknown, n: unknown) => void;
  type Props = { nodes: { id: string; type: string; className?: string; data: Record<string, unknown> }[]; edges: { id: string; hidden?: boolean }[]; nodeTypes: Record<string, React.ComponentType<{ data: unknown }>>;
    onNodeClick?: Handler; onNodeMouseEnter?: Handler; onNodeMouseLeave?: Handler; children?: React.ReactNode };
  return {
    ...actual,
    Handle: () => null,
    useReactFlow: () => ({ getViewport: () => ({ x: 0, y: 0, zoom: 0.5 }), ...viewport }),
    ReactFlow: ({ nodes, edges, nodeTypes, onNodeClick, onNodeMouseEnter, onNodeMouseLeave, children }: Props) => <div>{children}{nodes.map(node => {
      const Type = nodeTypes[node.type];
      return <div key={node.id} data-testid={node.id} className={node.className} onClick={() => onNodeClick?.({}, node)}
        onMouseEnter={() => onNodeMouseEnter?.({}, node)} onMouseLeave={() => onNodeMouseLeave?.({}, node)}><Type data={node.data} /></div>;
    })}{edges.filter(e => !e.hidden).map(e => <span key={e.id} data-testid={e.id} />)}</div>,
  };
});
vi.mock("../ViewportTools", () => ({ ViewportTools: () => null }));

const symbols = [
  { id: "py:a.py::<module>@1", revisionId: "r", language: "python", name: "<module>", qualifiedName: "<module>", kind: "module", filePath: "a.py", startLine: 1, endLine: 9 },
  { id: "py:a.py::run", revisionId: "r", language: "python", name: "run", qualifiedName: "run", kind: "function", filePath: "a.py", startLine: 1, endLine: 3 },
  { id: "py:b.py::<module>@1", revisionId: "r", language: "python", name: "<module>", qualifiedName: "<module>", kind: "module", filePath: "b.py", startLine: 1, endLine: 9 },
];
beforeEach(() => {
  useSymbolNavigation.setState({ history: [] });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const body = url.endsWith("/imports") ? { modules: [{ path: "a.py", moduleId: "m", symbolCount: 1 }, { path: "b.py", moduleId: "n", symbolCount: 0 }], imports: [{ sourcePath: "a.py", targetPath: "b.py", line: 1 }] }
      : url.endsWith("/calls") ? [] : { symbols, failures: [] };
    return new Response(JSON.stringify(body), { status: 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("shows modules without running anything, expands one and opens a function in the inspector", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><CodebaseCanvas workspaceId="w1" /></QueryClientProvider>);
  const module = await screen.findByRole("button", { name: "a.py" });
  expect(screen.getByRole("button", { name: "b.py" })).toBeTruthy();
  expect(module.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(module);
  fireEvent.click(await screen.findByText("run"));
  // Expanding keeps the zoom and never re-frames the whole canvas.
  expect(viewport.setViewport).toHaveBeenCalledWith(expect.objectContaining({ zoom: 0.5 }));
  expect(viewport.fitView).not.toHaveBeenCalled();
  expect(useSymbolNavigation.getState().history).toEqual(["py:a.py::run"]);
  fireEvent.click(screen.getByRole("button", { name: "a.py" }));
  await vi.waitFor(() => expect(screen.queryByText("run")).toBeNull());
});

it("hides files and folders from the canvas for the session", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><CodebaseCanvas workspaceId="w1" /></QueryClientProvider>);
  await screen.findByRole("button", { name: "a.py" });
  fireEvent.click(screen.getByRole("button", { name: "Files" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Show b.py" }));
  await vi.waitFor(() => expect(screen.queryByTestId("module:b.py")).toBeNull());
  expect(screen.getByTestId("module:a.py")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Files (1 hidden)" })).toBeTruthy();
  // What remains is framed again.
  await vi.waitFor(() => expect(viewport.fitView).toHaveBeenCalled());
  fireEvent.change(screen.getByRole("textbox", { name: /Hide patterns/ }), { target: { value: "*.py" } });
  expect(await screen.findByText(/Every file is hidden/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show all" }));
  expect(await screen.findByTestId("module:b.py")).toBeTruthy();
});

it("groups folders into one node each and opens them on click", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const body = url.endsWith("/imports")
      ? { modules: ["pkg/sub/x.py", "pkg/y.py", "main.py"].map(path => ({ path, moduleId: path, symbolCount: 0 })), imports: [{ sourcePath: "main.py", targetPath: "pkg/y.py", line: 1 }] }
      : url.endsWith("/calls") ? [] : { symbols: [], failures: [] };
    return new Response(JSON.stringify(body), { status: 200 });
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><CodebaseCanvas workspaceId="w1" /></QueryClientProvider>);
  await screen.findByTestId("module:pkg/y.py");
  fireEvent.change(screen.getByRole("combobox", { name: "Group" }), { target: { value: "1" } });
  const folder = await screen.findByRole("button", { name: "pkg/" });
  expect(screen.getByText("2 files")).toBeTruthy();
  expect(screen.queryByTestId("module:pkg/y.py")).toBeNull();
  fireEvent.click(folder);
  // Opening pkg shows its file and keeps its subfolder grouped.
  expect(await screen.findByTestId("module:pkg/y.py")).toBeTruthy();
  expect(screen.getByTestId("folder:pkg/sub")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Collapse pkg/ into one node" }));
  expect(await screen.findByTestId("folder:pkg")).toBeTruthy();
});

it("focuses on a module and its neighbours, widening by hops", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const body = url.endsWith("/imports")
      ? { modules: ["a.py", "b.py", "c.py", "d.py"].map(path => ({ path, moduleId: path, symbolCount: 0 })),
        imports: [{ sourcePath: "a.py", targetPath: "b.py", line: 1 }, { sourcePath: "b.py", targetPath: "c.py", line: 1 }] }
      : url.endsWith("/calls") ? [] : { symbols: [], failures: [] };
    return new Response(JSON.stringify(body), { status: 200 });
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><CodebaseCanvas workspaceId="w1" /></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Focus on a.py" }));
  await vi.waitFor(() => expect(screen.queryByTestId("module:c.py")).toBeNull());
  expect(screen.getByTestId("module:b.py")).toBeTruthy();
  expect(screen.queryByTestId("module:d.py")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "More hops" }));
  expect(await screen.findByTestId("module:c.py")).toBeTruthy();
  expect(screen.queryByTestId("module:d.py")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show all" }));
  expect(await screen.findByTestId("module:d.py")).toBeTruthy();
  expect(screen.queryByRole("group", { name: "Focus" })).toBeNull();
});

it("filters edges by kind, or to the hovered node only, without moving anything", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const body = url.endsWith("/imports")
      ? { modules: ["a.py", "b.py", "c.py"].map(path => ({ path, moduleId: path, symbolCount: 0 })),
        imports: [{ sourcePath: "a.py", targetPath: "b.py", line: 1 }, { sourcePath: "b.py", targetPath: "c.py", line: 1 }] }
      : url.endsWith("/calls") ? [] : { symbols: [], failures: [] };
    return new Response(JSON.stringify(body), { status: 200 });
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><CodebaseCanvas workspaceId="w1" /></QueryClientProvider>);
  const ab = "import:module:a.py->module:b.py", bc = "import:module:b.py->module:c.py";
  expect(await screen.findByTestId(ab)).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: "Imports" }));
  expect(screen.queryByTestId(ab)).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "Imports" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Only hovered or selected" }));
  expect(screen.queryByTestId(ab)).toBeNull();
  fireEvent.mouseEnter(screen.getByTestId("module:c.py"));
  expect(screen.getByTestId(bc)).toBeTruthy();
  expect(screen.queryByTestId(ab)).toBeNull();
  fireEvent.mouseLeave(screen.getByTestId("module:c.py"));
  expect(screen.queryByTestId(bc)).toBeNull();
});

it("highlights search matches, dims the rest and frames them on Enter", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><CodebaseCanvas workspaceId="w1" /></QueryClientProvider>);
  await screen.findByTestId("module:a.py");
  const search = screen.getByRole("searchbox", { name: "Search the canvas" });
  // "run" is a function inside a.py, so the closed module matches.
  fireEvent.change(search, { target: { value: "RUN" } });
  await vi.waitFor(() => expect(screen.getByTestId("module:a.py").className).toBe("codebase-match"));
  expect(screen.getByTestId("module:b.py").className).toBe("codebase-dimmed");
  expect(screen.getByRole("status").textContent).toBe("1 match");
  viewport.fitView.mockClear();
  fireEvent.keyDown(search, { key: "Enter" });
  await vi.waitFor(() => expect(viewport.fitView).toHaveBeenCalledWith(expect.objectContaining({ nodes: [{ id: "module:a.py" }] })));
  fireEvent.keyDown(search, { key: "Escape" });
  await vi.waitFor(() => expect(screen.getByTestId("module:b.py").className).toBe(""));
});
