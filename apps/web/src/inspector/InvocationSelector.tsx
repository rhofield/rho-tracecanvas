import type { InvocationTree } from "../canvas/graph/invocationTree";
import { durationNs, formatDuration } from "./format";

interface Props {
  tree: InvocationTree;
  invocationIds: string[];
  selectedId: string;
  onSelect: (id: string) => void;
}

/** Picks one of a node's repeated invocations, in execution order. */
export function InvocationSelector({ tree, invocationIds, selectedId, onSelect }: Props) {
  if (invocationIds.length < 2) return null;
  const index = Math.max(0, invocationIds.indexOf(selectedId));
  const step = (delta: number) => onSelect(invocationIds[(index + delta + invocationIds.length) % invocationIds.length]);
  const button = "rounded px-2 py-0.5 text-zinc-300 hover:bg-zinc-800";
  return <div role="group" aria-label="Invocation" className="flex items-center gap-1 text-xs">
    <button type="button" className={button} aria-label="Previous invocation" onClick={() => step(-1)}>‹</button>
    <select aria-label="Select invocation" className="min-w-0 flex-1 rounded bg-zinc-900 px-1 py-0.5"
      value={invocationIds[index]} onChange={event => onSelect(event.target.value)}>
      {invocationIds.map((id, i) => {
        const invocation = tree.byId.get(id)?.invocation;
        const detail = invocation ? ` · ${invocation.status} · ${formatDuration(durationNs(invocation))}` : "";
        return <option key={id} value={id}>{`Call ${i + 1} of ${invocationIds.length}${detail}`}</option>;
      })}
    </select>
    <button type="button" className={button} aria-label="Next invocation" onClick={() => step(1)}>›</button>
  </div>;
}
