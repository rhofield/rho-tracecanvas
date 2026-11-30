import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";

function renderApp() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
}

function mockWorkspaces(body: unknown, ok = true) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => body })),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("App", () => {
  it("renders the three-pane layout", () => {
    mockWorkspaces([]);
    renderApp();
    expect(screen.getByRole("heading", { name: "TraceCanvas" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Explorer" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Canvas" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Inspector" })).toBeTruthy();
  });

  it("toggles the inspector", () => {
    mockWorkspaces([]);
    renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Hide inspector" }));
    expect(screen.queryByRole("region", { name: "Inspector" })).toBeNull();
  });

  it("shows the open workspace", async () => {
    mockWorkspaces([{ id: "abc", name: "basic_project", root: "/repos/basic_project" }]);
    renderApp();
    expect((await screen.findAllByText("basic_project")).length).toBeGreaterThan(0);
  });

  it("reports an unreachable server", async () => {
    mockWorkspaces(null, false);
    renderApp();
    expect(await screen.findByText("Cannot reach the TraceCanvas server.")).toBeTruthy();
  });
});
