import { useQuery } from "@tanstack/react-query";
import { useWorkspaces } from "../api/workspaces";
import { useInspectionStore } from "../stores/inspection";

export interface SourceFileEntry { path: string; size: number; sha256: string; }
export type FileState = "unchanged" | "changed" | "missing";
export type Staleness =
  | { status: "unknown" }
  | { status: "current" | "stale"; files: Map<string, FileState>; changed: string[] };

/** Source hashes the agent stored in the run metadata, if this trace has them. */
export function recordedSources(metadata: Record<string, unknown> | undefined): Record<string, string> | undefined {
  const sources = metadata?.sources;
  if (!sources || typeof sources !== "object" || Array.isArray(sources)) return undefined;
  const entries = Object.entries(sources).filter((e): e is [string, string] => typeof e[1] === "string");
  return Object.fromEntries(entries);
}

/** Compare the hashes recorded with the trace to the workspace as it is now. */
export function compareSources(recorded: Record<string, string> | undefined, current: SourceFileEntry[]): Staleness {
  if (!recorded) return { status: "unknown" };
  const now = new Map(current.map(f => [f.path, f.sha256]));
  const files = new Map<string, FileState>();
  for (const [path, hash] of Object.entries(recorded)) {
    const currentHash = now.get(path);
    files.set(path, currentHash === undefined ? "missing" : currentHash === hash ? "unchanged" : "changed");
  }
  const changed = [...files].filter(([, state]) => state !== "unchanged").map(([path]) => path).sort();
  return { status: changed.length ? "stale" : "current", files, changed };
}

async function fetchSourceFiles(workspaceId: string): Promise<SourceFileEntry[]> {
  const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/files`);
  if (!response.ok) throw new Error(`Failed to scan the workspace (${response.status}).`);
  return response.json();
}

/** Whether the open recording's source files still match the workspace. */
export function useStaleness(): Staleness {
  const workspaceId = useWorkspaces().data?.[0]?.id;
  const recording = useInspectionStore(s => s.recording);
  const recorded = recordedSources(recording?.run.metadata);
  const query = useQuery({
    queryKey: ["source-files", workspaceId, recording?.run.id],
    queryFn: () => fetchSourceFiles(workspaceId!),
    enabled: Boolean(workspaceId && recorded),
    staleTime: 10_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  if (!recorded || !query.data) return { status: "unknown" };
  return compareSources(recorded, query.data);
}
