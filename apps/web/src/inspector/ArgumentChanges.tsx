import type { SnapshotSource } from "./snapshots";
import { useSnapshot } from "./snapshots";
import { ValueTree, type ValueNode } from "./ValueTree";

const fieldsOf = (value: unknown): Record<string, ValueNode> =>
  (value as { fields?: Record<string, ValueNode> } | undefined)?.fields ?? {};

/** Arguments whose recorded value differs between call and return. */
export function changedArguments(before: unknown, after: unknown) {
  const old = fieldsOf(before);
  return Object.entries(fieldsOf(after))
    .filter(([name, node]) => JSON.stringify(old[name]) !== JSON.stringify(node))
    .map(([name, node]) => ({ name, before: old[name], after: node }));
}

/** Before/after view of the arguments a call modified in place. */
export function ArgumentChanges({ source, beforeId, afterId }: { source?: SnapshotSource; beforeId?: string; afterId?: string }) {
  const before = useSnapshot(source, beforeId);
  const after = useSnapshot(source, afterId);
  if (!afterId) return <p className="text-zinc-500">No argument was modified in place.</p>;
  if (before.isError || after.isError) return <p role="alert" className="text-red-400">{(before.error ?? after.error)?.message}</p>;
  if (!after.data || (beforeId && !before.data)) return <p role="status" className="text-zinc-500">Comparing arguments…</p>;
  const changes = changedArguments(before.data?.value, after.data.value);
  return <ul className="flex flex-col gap-2">
    {changes.map(change => <li key={change.name} aria-label={`${change.name} changed`} className="rounded border border-amber-900/60 p-2">
      <p className="mb-1 font-mono text-xs text-amber-300">{change.name}</p>
      <p className="text-xs text-zinc-500">At call</p>
      {change.before ? <ValueTree value={change.before} openDepth={2} /> : <p className="text-zinc-500">Not captured.</p>}
      <p className="mt-1 text-xs text-zinc-500">At return</p>
      <ValueTree value={change.after} openDepth={2} />
    </li>)}
  </ul>;
}
