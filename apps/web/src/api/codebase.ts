import { useQuery } from "@tanstack/react-query";

export interface CodebaseModule { path: string; moduleId: string; symbolCount: number; }
export interface ModuleImport { sourcePath: string; targetPath: string; line: number; }
export interface ImportGraph { modules: CodebaseModule[]; imports: ModuleImport[]; }
export interface StaticCall { callerId: string; calleeId: string; count: number; lines: number[]; provenance: "statically_inferred"; }

async function get<T>(workspaceId: string, path: string, what: string): Promise<T> {
  const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/${path}`);
  if (!response.ok) throw new Error(`Failed to load ${what} (${response.status}).`);
  return response.json();
}

export const fetchImports = (workspaceId: string) => get<ImportGraph>(workspaceId, "imports", "the module graph");
export const fetchCalls = (workspaceId: string) => get<StaticCall[]>(workspaceId, "calls", "static calls");

/** Project files and the imports between them, found by parsing (never running) the source. */
export function useImportGraph(workspaceId: string | undefined) {
  return useQuery({ queryKey: ["imports", workspaceId], queryFn: () => fetchImports(workspaceId!), enabled: Boolean(workspaceId), staleTime: 30_000, retry: false });
}

/** Statically resolved calls between project symbols. */
export function useStaticCalls(workspaceId: string | undefined) {
  return useQuery({ queryKey: ["calls", workspaceId], queryFn: () => fetchCalls(workspaceId!), enabled: Boolean(workspaceId), staleTime: 30_000, retry: false });
}
