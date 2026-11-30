import { useQuery, useQueryClient } from "@tanstack/react-query";

export interface DiscoveredTest { nodeId: string; name: string; filePath: string; line: number | null; markers: string[]; }

async function fetchTests(workspaceId: string, refresh: boolean): Promise<DiscoveredTest[]> {
  const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/tests${refresh ? "?refresh=true" : ""}`);
  if (response.status === 422) throw new Error((await response.json()).detail ?? "pytest could not collect the tests.");
  if (!response.ok) throw new Error(`Failed to discover tests (${response.status}).`);
  return (await response.json()).tests;
}

/** The workspace's pytest tests. Collection runs project code, so only call it for a trusted workspace. */
export function useTests(workspaceId: string | undefined, trusted: boolean) {
  return useQuery({
    queryKey: ["tests", workspaceId],
    queryFn: () => fetchTests(workspaceId!, false),
    enabled: Boolean(workspaceId && trusted),
    staleTime: Infinity,
    retry: false,
  });
}

/** Re-collect tests after the project's test files changed. */
export function useRefreshTests(workspaceId: string | undefined) {
  const client = useQueryClient();
  return () => client.fetchQuery({ queryKey: ["tests", workspaceId], queryFn: () => fetchTests(workspaceId!, true), staleTime: 0 });
}
