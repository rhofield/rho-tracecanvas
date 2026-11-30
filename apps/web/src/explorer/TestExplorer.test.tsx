import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DiscoveredTest } from "../api/tests";
import { useTestSelection } from "../stores/tests";
import { TestExplorer } from "./TestExplorer";
import { groupByFile, searchTests, testLabel } from "./testSearch";

const t = (nodeId: string, markers: string[] = []): DiscoveredTest => ({
  nodeId, name: nodeId.split("::").at(-1)!, filePath: nodeId.split("::")[0], line: 1, markers,
});
const tests = [
  t("tests/test_cart.py::test_total"),
  t("tests/test_cart.py::TestCart::test_add[apple]", ["slow"]),
  t("tests/test_pay.py::test_refund", ["network"]),
];

it("filters by every term across node id and markers", () => {
  expect(searchTests(tests, "")).toHaveLength(3);
  expect(searchTests(tests, "cart ADD").map(x => x.nodeId)).toEqual([tests[1].nodeId]);
  expect(searchTests(tests, "mark:network").map(x => x.name)).toEqual(["test_refund"]);
  expect(searchTests(tests, "mark:net")).toEqual([]);
  expect(searchTests(tests, "slow")).toEqual([tests[1]]);
  expect(groupByFile(tests).map(([file, g]) => [file, g.length])).toEqual([["tests/test_cart.py", 2], ["tests/test_pay.py", 1]]);
  expect(testLabel(tests[1])).toBe("TestCart::test_add[apple]");
});

const workspace = { id: "w1", name: "shop", root: "/repos/shop" };

function renderExplorer(trusted: boolean, respond: (url: string) => { status: number; body: unknown }) {
  const fetch = vi.fn(async (url: string) => {
    const { status, body } = respond(url);
    return { ok: status < 400, status, json: async () => body };
  });
  vi.stubGlobal("fetch", fetch);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><TestExplorer workspace={{ ...workspace, trusted }} /></QueryClientProvider>);
  return fetch;
}

beforeEach(() => act(() => useTestSelection.getState().selectTest(undefined)));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("asks for trust before collecting anything", async () => {
  const fetch = renderExplorer(false, () => ({ status: 200, body: { ...workspace, trusted: true } }));
  fireEvent.click(screen.getByRole("button", { name: "Trust and find tests" }));
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/workspaces/w1/trust", { method: "POST" }));
  expect(fetch.mock.calls.some(([url]) => String(url).endsWith("/tests"))).toBe(false);
});

it("lists, searches and selects tests", async () => {
  renderExplorer(true, () => ({ status: 200, body: { tests } }));
  expect(await screen.findByText("3 tests")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Search tests"), { target: { value: "refund" } });
  expect(screen.getByText("1 of 3 tests")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /test_refund/ }));
  expect(useTestSelection.getState().selectedTestId).toBe("tests/test_pay.py::test_refund");
  expect(screen.getByRole("button", { name: /test_refund/ }).getAttribute("aria-pressed")).toBe("true");
});

it("shows pytest's collection error", async () => {
  renderExplorer(true, () => ({ status: 422, body: { detail: "ModuleNotFoundError: no module named shop" } }));
  expect((await screen.findByRole("alert")).textContent).toContain("ModuleNotFoundError");
});
