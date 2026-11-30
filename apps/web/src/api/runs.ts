import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export type RunState = "queued" | "running" | "passed" | "failed" | "error" | "skipped" | "not_run" | "timeout" | "cancelled";

export interface RunRecord {
  id: string;
  workspaceId: string;
  testId: string;
  state: RunState;
  createdAt: number;
  startedAt?: number | null;
  finishedAt?: number | null;
  durationS?: number | null;
  hasTrace: boolean;
  traceBytes: number;
  exitCode?: number | null;
  message?: string | null;
}

export const isActive = (run: RunRecord) => run.state === "queued" || run.state === "running";

async function json<T>(response: Response, what: string): Promise<T> {
  if (!response.ok) {
    const detail = await response.json().then(b => b?.detail, () => undefined);
    throw new Error(typeof detail === "string" ? detail : `Failed to ${what} (${response.status}).`);
  }
  return response.json();
}

/** Run history, newest first; polled while a run is in progress. */
export function useRuns(workspaceId: string | undefined) {
  return useQuery({
    queryKey: ["runs", workspaceId],
    queryFn: async () => {
      const runs = await json<RunRecord[]>(await fetch(`/api/runs?workspace_id=${encodeURIComponent(workspaceId!)}`), "load run history");
      if (!Array.isArray(runs)) throw new Error("Unexpected run history response.");
      return runs;
    },
    enabled: Boolean(workspaceId),
    refetchInterval: query => query.state.data?.some(isActive) ? 500 : false,
  });
}

export function useStartRun() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ workspaceId, testId }: { workspaceId: string; testId: string }) =>
      json<RunRecord>(await fetch("/api/runs", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workspaceId, testId }),
      }), "start the run"),
    onSuccess: run => client.invalidateQueries({ queryKey: ["runs", run.workspaceId] }),
  });
}

export async function fetchTrace(runId: string): Promise<string> {
  const response = await fetch(`/api/runs/${encodeURIComponent(runId)}/trace`);
  if (!response.ok) throw new Error(response.status === 404 ? "This run has no recording." : `Failed to load the recording (${response.status}).`);
  return response.text();
}

/** Stop a queued or running recording. */
export function useCancelRun() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (runId: string) =>
      json<RunRecord>(await fetch(`/api/runs/${encodeURIComponent(runId)}/cancel`, { method: "POST" }), "cancel the run"),
    onSettled: run => client.invalidateQueries({ queryKey: ["runs", run?.workspaceId] }),
  });
}

export interface StorageSummary {
  runs: number;
  bytes: number;
  policy: { maxRunsPerWorkspace: number; maxTotalMb: number; maxAgeDays: number };
}

export function useStorageSummary(workspaceId: string | undefined) {
  return useQuery({
    queryKey: ["runs", workspaceId, "storage"],
    queryFn: async () => json<StorageSummary>(await fetch(`/api/runs/storage?workspace_id=${encodeURIComponent(workspaceId!)}`), "load storage use"),
    enabled: Boolean(workspaceId),
  });
}

/** Delete one recording, or every finished recording of the workspace when `runId` is omitted. */
export function useDeleteRuns(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (runId?: string) => {
      const url = runId ? `/api/runs/${encodeURIComponent(runId)}` : `/api/runs?workspace_id=${encodeURIComponent(workspaceId)}`;
      const response = await fetch(url, { method: "DELETE" });
      if (!response.ok && response.status !== 404) {
        const detail = await response.json().then(b => b?.detail, () => undefined);
        throw new Error(typeof detail === "string" ? detail : `Failed to delete (${response.status}).`);
      }
    },
    onSettled: () => client.invalidateQueries({ queryKey: ["runs", workspaceId] }),
  });
}
