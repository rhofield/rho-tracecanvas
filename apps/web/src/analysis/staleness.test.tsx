import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Recording } from "../canvas/recording";
import { useInspectionStore } from "../stores/inspection";
import { StaleSourceBanner } from "./StaleSourceBanner";
import { compareSources, recordedSources } from "./staleness";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); act(() => useInspectionStore.getState().setRecording(undefined)); });

const file = (path: string, sha256: string) => ({ path, size: 1, sha256 });

it("reads recorded hashes defensively", () => {
  expect(recordedSources(undefined)).toBeUndefined();
  expect(recordedSources({ sources: ["x"] })).toBeUndefined();
  expect(recordedSources({ sources: { "a.py": "h", "b.py": 3 } })).toEqual({ "a.py": "h" });
});

it("classifies files as unchanged, changed or missing", () => {
  expect(compareSources(undefined, [])).toEqual({ status: "unknown" });
  const result = compareSources({ "a.py": "1", "b.py": "2", "c.py": "3" }, [file("a.py", "1"), file("b.py", "X")]);
  expect(result.status).toBe("stale");
  if (result.status === "unknown") throw new Error("unreachable");
  expect([...result.files]).toEqual([["a.py", "unchanged"], ["b.py", "changed"], ["c.py", "missing"]]);
  expect(result.changed).toEqual(["b.py", "c.py"]);
  expect(compareSources({ "a.py": "1" }, [file("a.py", "1")]).status).toBe("current");
});

function showBanner(sources: Record<string, string> | undefined, files: ReturnType<typeof file>[]) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
    ok: true, status: 200, json: async () => url.endsWith("/files") ? files : [{ id: "ws", name: "w", root: "/w" }],
  })));
  act(() => useInspectionStore.getState().setRecording({ run: { id: "run", metadata: sources ? { sources } : {} }, sources: new Map() } as unknown as Recording));
  render(<QueryClientProvider client={new QueryClient()}><StaleSourceBanner /></QueryClientProvider>);
}

it("warns when recorded files changed", async () => {
  showBanner({ "a.py": "1", "b.py": "2" }, [file("a.py", "changed")]);
  expect((await screen.findByRole("alert")).textContent).toContain("Source changed since this recording: a.py, b.py (deleted).");
});

it("stays quiet for current sources and traces without hashes", async () => {
  showBanner({ "a.py": "1" }, [file("a.py", "1")]);
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(screen.queryByRole("alert")).toBeNull();
  cleanup();
  showBanner(undefined, []);
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(screen.queryByRole("alert")).toBeNull();
});
