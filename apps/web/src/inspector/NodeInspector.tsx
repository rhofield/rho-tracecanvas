import type { InvocationNode } from "../canvas/graph/invocationTree";
import { useInspectionStore } from "../stores/inspection";
import { ArgumentChanges } from "./ArgumentChanges";
import { durationNs, formatDuration } from "./format";
import { SnapshotView } from "./SnapshotView";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section aria-label={title} className="flex flex-col gap-1">
    <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{title}</h3>
    {children}
  </section>;
}

/** The post-call argument snapshot the recorder writes when arguments changed in place. */
export function argumentsAfterId(node: InvocationNode): string | undefined {
  const exit = [...node.events].reverse().find(e => e.type === "return" || e.type === "unwind");
  const id = exit?.metadata?.argumentsAfterSnapshotId;
  return typeof id === "string" ? id : undefined;
}

/** Recorded data for the selected workflow node: inputs, output, duration and in-place changes. */
export function NodeInspector() {
  const { recording, node } = useInspectionStore();
  if (!recording || !node) return <p>Select a node to inspect it.</p>;
  const entry = recording.tree.byId.get(node.invocationIds[0]);
  if (!entry) return <p>This node has no recorded invocation.</p>;
  const { invocation } = entry;
  const source = recording.snapshots;
  const afterId = argumentsAfterId(entry);
  return <div className="flex flex-col gap-4">
    <header>
      <p className="font-medium text-zinc-100">{node.label}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-xs">
        <dt className="text-zinc-500">Status</dt><dd>{invocation.status}</dd>
        <dt className="text-zinc-500">Duration</dt><dd>{formatDuration(durationNs(invocation))}</dd>
      </dl>
    </header>
    <Section title="Input">
      <SnapshotView source={source} id={invocation.inputSnapshotId} empty="Arguments were not captured." />
    </Section>
    <Section title="Output">
      <SnapshotView source={source} id={invocation.outputSnapshotId}
        empty={invocation.status === "returned" ? "The return value was not captured." : "No value was returned."} />
    </Section>
    {invocation.status !== "running" && invocation.status !== "incomplete" && <Section title="Changed arguments">
      <ArgumentChanges source={source} beforeId={invocation.inputSnapshotId} afterId={afterId} />
    </Section>}
  </div>;
}
