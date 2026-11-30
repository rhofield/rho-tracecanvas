import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";

export interface Workspace {
  id: string;
  name: string;
  root: string;
  /** Interpreter used to collect and run the workspace's tests. */
  python?: string;
  trusted?: boolean;
}

export async function fetchWorkspaces(): Promise<Workspace[]> {
  const response = await fetch("/api/workspaces");
  if (!response.ok) throw new Error(`Failed to load workspaces (${response.status})`);
  return response.json();
}

export function useWorkspaces() {
  return useQuery({ queryKey: ["workspaces"], queryFn: fetchWorkspaces });
}

/** The workspace the user picked in the explorer; unset means the first one the server opened. */
export const useActiveWorkspaceId = create<{ id?: string; choose: (id: string | undefined) => void }>(set => ({
  id: undefined,
  choose: id => set({ id }),
}));

export function useActiveWorkspace(): Workspace | undefined {
  const data = useWorkspaces().data;
  const workspaces = Array.isArray(data) ? data : undefined;
  const id = useActiveWorkspaceId(s => s.id);
  return workspaces?.find(w => w.id === id) ?? workspaces?.[0];
}

export async function openWorkspace(path: string): Promise<Workspace> {
  const response = await fetch("/api/workspaces", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path }),
  });
  if (response.status === 400) throw new Error((await response.json()).detail ?? "Not a folder.");
  if (!response.ok) throw new Error(`Failed to open the folder (${response.status}).`);
  return response.json();
}

/** Open (or reopen) a folder on the server and make it the active workspace. */
export function useOpenWorkspace() {
  const client = useQueryClient();
  const choose = useActiveWorkspaceId(s => s.choose);
  return useMutation({
    mutationFn: openWorkspace,
    onSuccess: async workspace => {
      await client.invalidateQueries({ queryKey: ["workspaces"] });
      choose(workspace.id);
    },
  });
}

/** Allow the server to run this workspace's code (collecting and recording tests). */
export function useTrustWorkspace() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (workspaceId: string) => {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/trust`, { method: "POST" });
      if (!response.ok) throw new Error(`Failed to trust the workspace (${response.status}).`);
      return response.json() as Promise<Workspace>;
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["workspaces"] }),
  });
}
