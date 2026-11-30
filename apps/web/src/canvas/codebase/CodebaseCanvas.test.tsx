import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CodebaseCanvas } from "./CodebaseCanvas";
import { useSymbolNavigation } from "../../stores/symbolNavigation";

vi.mock("@xyflow/react", async () => {
  const actual = await vi.importActual<typeof import("@xyflow/react")>("@xyflow/react");
  type Props = { nodes: { id: string; type: string; data: Record<string, unknown> }[]; nodeTypes: Record<string, React.ComponentType<{ data: unknown }>>; onNodeClick?: (e: unknown, n: unknown) => void };
  return {
    ...actual,
    Handle: () => null,
    useReactFlow: () => ({ fitView: () => Promise.resolve(true) }),
    ReactFlow: ({ nodes, nodeTypes, onNodeClick }: Props) => <div>{nodes.map(node => {
      const Type = nodeTypes[node.type];
      return <div key={node.id} data-testid={node.id} onClick={() => onNodeClick?.({}, node)}><Type data={node.data} /></div>;
    })}</div>,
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
  const module = await screen.findByRole("button", { name: /a\.py/ });
  expect(screen.getByRole("button", { name: /b\.py/ })).toBeTruthy();
  expect(module.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(module);
  fireEvent.click(await screen.findByText("run"));
  expect(useSymbolNavigation.getState().history).toEqual(["py:a.py::run"]);
  fireEvent.click(screen.getByRole("button", { name: /a\.py/ }));
  await vi.waitFor(() => expect(screen.queryByText("run")).toBeNull());
});
