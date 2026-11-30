import { useQuery } from "@tanstack/react-query";

export interface Workspace {
  id: string;
  name: string;
  root: string;
}

export async function fetchWorkspaces(): Promise<Workspace[]> {
  const response = await fetch("/api/workspaces");
  if (!response.ok) throw new Error(`Failed to load workspaces (${response.status})`);
  return response.json();
}

export function useWorkspaces() {
  return useQuery({ queryKey: ["workspaces"], queryFn: fetchWorkspaces });
}
