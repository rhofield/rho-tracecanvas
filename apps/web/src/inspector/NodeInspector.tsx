import { useInspectionStore } from "../stores/inspection";
import { SnapshotView } from "./SnapshotView";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section aria-label={title} className="flex flex-col gap-1">
    <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{title}</h3>
    {children}
  </section>;
}

/** Recorded data for the selected workflow node. */
export function NodeInspector() {
  const { recording, node } = useInspectionStore();
  if (!recording || !node) return <p>Select a node to inspect it.</p>;
  const invocation = recording.tree.byId.get(node.invocationIds[0])?.invocation;
  if (!invocation) return <p>This node has no recorded invocation.</p>;
  return <div className="flex flex-col gap-4">
    <header>
      <p className="font-medium text-zinc-100">{node.label}</p>
      <p className="text-xs text-zinc-500">{invocation.status}</p>
    </header>
    <Section title="Arguments">
      <SnapshotView source={recording.snapshots} id={invocation.inputSnapshotId} empty="Arguments were not captured." />
    </Section>
    <Section title="Return value">
      <SnapshotView source={recording.snapshots} id={invocation.outputSnapshotId}
        empty={invocation.status === "returned" ? "The return value was not captured." : "No value was returned."} />
    </Section>
  </div>;
}
