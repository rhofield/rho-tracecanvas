import { useQuery } from "@tanstack/react-query";

export interface SourceFile { path: string; content: string; }

export async function fetchSource(workspaceId: string, path: string): Promise<SourceFile> {
  const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/source?path=${encodeURIComponent(path)}`);
  if (response.status === 404) throw new Error(`${path} is not available in this workspace.`);
  if (!response.ok) throw new Error(`Failed to load ${path} (${response.status}).`);
  return response.json();
}

/** Current contents of a workspace file. Disabled until both ids are known. */
export function useSource(workspaceId: string | undefined, path: string | undefined) {
  return useQuery({
    queryKey: ["source", workspaceId, path],
    queryFn: () => fetchSource(workspaceId!, path!),
    enabled: Boolean(workspaceId && path),
    staleTime: 30_000,
    retry: false,
  });
}
