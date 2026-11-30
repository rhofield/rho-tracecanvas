import type { SnapshotSource } from "./snapshots";
import { useSnapshot } from "./snapshots";
import { ValueTree } from "./ValueTree";

/** Loads one snapshot on demand and renders it as an expandable tree. */
export function SnapshotView({ source, id, empty }: { source?: SnapshotSource; id?: string; empty: string }) {
  const query = useSnapshot(source, id);
  if (!id) return <p className="text-zinc-500">{empty}</p>;
  if (query.isPending) return <p role="status" className="text-zinc-500">Loading value…</p>;
  if (query.isError) return <p role="alert" className="text-red-400">{query.error.message}</p>;
  const snapshot = query.data;
  return <div className="flex flex-col gap-1">
    {(snapshot.truncated || snapshot.redacted) && <p className="text-xs text-amber-300">
      {[snapshot.truncated && "Truncated by capture limits", snapshot.redacted && "Sensitive values redacted"].filter(Boolean).join(" · ")}
    </p>}
    <ValueTree value={snapshot.value} />
  </div>;
}
