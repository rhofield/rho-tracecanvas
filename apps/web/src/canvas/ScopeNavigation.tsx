import { pathToRoot, type InvocationTree } from "./graph/invocationTree";
import { invocationChoices, openInvocation, resolveScope } from "./graph/navigation";
import type { WorkflowNode } from "./graph/projection";

interface ScopeNavigationProps {
  tree: InvocationTree;
  scopeId: string;
  onNavigate: (invocationId: string) => void;
  pendingNode?: WorkflowNode;
  onDismiss?: () => void;
}

export function ScopeNavigation({ tree, scopeId, onNavigate, pendingNode, onDismiss }: ScopeNavigationProps) {
  const scope = resolveScope(tree, scopeId);
  if (!scope) return null;
  const path = pathToRoot(scope);
  return (
    <div className="border-b border-zinc-800 bg-zinc-950 px-3 py-2 text-sm">
      <nav aria-label="Workflow breadcrumbs">
        <ol className="flex flex-wrap items-center gap-2">
          {path.map((entry, index) => (
            <li key={entry.invocation.id} className="flex items-center gap-2">
              {index > 0 && <span aria-hidden="true" className="text-zinc-500">/</span>}
              {entry === scope ? (
                <span aria-current="page" title={entry.invocation.id}>{entry.symbol?.name ?? entry.invocation.symbolId}</span>
              ) : (
                <button type="button" onClick={() => onNavigate(entry.invocation.id)}
                  title={entry.invocation.id} className="rounded px-1 text-blue-300 hover:bg-zinc-800">
                  {entry.symbol?.name ?? entry.invocation.symbolId}
                </button>
              )}
            </li>
          ))}
        </ol>
      </nav>
      {pendingNode && (
        <section aria-label="Choose invocation" className="mt-3 rounded border border-zinc-700 p-2">
          <p className="mb-2">Choose a {pendingNode.label} invocation to open:</p>
          <ul className="max-h-48 overflow-auto">
            {invocationChoices(tree, pendingNode).map((entry, index) => {
              const target = openInvocation(tree, scope.invocation.id, pendingNode, entry.invocation.id);
              return (
                <li key={entry.invocation.id}>
                  <button type="button" disabled={!target}
                    onClick={() => target && onNavigate(target.invocation.id)}
                    className="w-full rounded px-2 py-1 text-left hover:bg-zinc-800 disabled:cursor-default disabled:text-zinc-500">
                    {index + 1}. {entry.invocation.id} · {entry.invocation.status}
                    {!target && " · No nested calls"}
                  </button>
                </li>
              );
            })}
          </ul>
          {onDismiss && <button type="button" onClick={onDismiss} className="mt-2 rounded px-2 py-1 hover:bg-zinc-800">Cancel</button>}
        </section>
      )}
    </div>
  );
}
