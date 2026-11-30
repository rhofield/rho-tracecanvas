import type { InvocationNode, InvocationTree } from "./invocationTree";
import type { WorkflowNode } from "./projection";

/** Invalid or stale scope ids fall back to the first recorded entry point. */
export function resolveScope(tree: InvocationTree, invocationId?: string): InvocationNode | undefined {
  return (invocationId ? tree.byId.get(invocationId) : undefined) ?? tree.roots[0];
}

/** Preserve execution order, including leaf invocations in a repeated group. */
export function invocationChoices(tree: InvocationTree, node: WorkflowNode): InvocationNode[] {
  return node.invocationIds.flatMap((id) => {
    const invocation = tree.byId.get(id);
    return invocation ? [invocation] : [];
  });
}

/** Open (focus on) a call inside the current scope. Repeated groups always require a deliberate choice; never guess an iteration. */
export function openInvocation(
  tree: InvocationTree,
  scopeId: string,
  node: WorkflowNode,
  invocationId?: string,
): InvocationNode | undefined {
  const id = invocationId ?? (node.invocationIds.length === 1 ? node.invocationIds[0] : undefined);
  if (!id || !node.invocationIds.includes(id)) return undefined;
  const invocation = tree.byId.get(id);
  return invocation && invocation.children.length > 0 && within(invocation, scopeId) ? invocation : undefined;
}

/** True when `scopeId` is a strict ancestor of `node`: only calls inside the current scope can be opened. */
function within(node: InvocationNode, scopeId: string): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (current.invocation.id === scopeId) return true;
  }
  return false;
}
