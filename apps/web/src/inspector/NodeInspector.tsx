import type { InvocationNode } from "../canvas/graph/invocationTree";
import { useWorkspaces } from "../api/workspaces";
import { useInspectionStore } from "../stores/inspection";
import { ArgumentChanges } from "./ArgumentChanges";
import { ExceptionView } from "./ExceptionView";
import { InvocationSelector } from "./InvocationSelector";
import { BranchesView } from "./BranchesView";
import { DefinitionView } from "./DefinitionView";
import { durationNs, formatDuration } from "./format";
import { SnapshotView } from "./SnapshotView";
import { SourceViewer } from "./SourceViewer";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section aria-label={title} className="flex flex-col gap-1">
    <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{title}</h3>
    {children}
  </section>;
}

const exitEvent = (node: InvocationNode) => [...node.events].reverse().find(e => e.type === "return" || e.type === "unwind");

/** The post-call argument snapshot the recorder writes when arguments changed in place. */
export function argumentsAfterId(node: InvocationNode): string | undefined {
  const id = exitEvent(node)?.metadata?.argumentsAfterSnapshotId;
  return typeof id === "string" ? id : undefined;
}

/** Snapshots of exceptions raised inside a call and caught before it exited. */
export function handledExceptionIds(node: InvocationNode): string[] {
  const escaped = node.invocation.exceptionSnapshotId;
  const ids = node.events.filter(e => e.type === "exception" && e.snapshotId && e.snapshotId !== escaped).map(e => e.snapshotId!);
  return [...new Set(ids)];
}

/** Recorded data for the selected workflow node: inputs, output, duration and in-place changes. */
export function NodeInspector() {
  const { recording, node, invocationId, selectInvocation } = useInspectionStore();
  const workspaceId = useWorkspaces().data?.[0]?.id;
  if (!recording || !node) return <p>Select a node to inspect it.</p>;
  const selectedId = invocationId && node.invocationIds.includes(invocationId) ? invocationId : node.invocationIds[0];
  const entry = recording.tree.byId.get(selectedId);
  if (!entry) return <p>This node has no recorded invocation.</p>;
  const { invocation } = entry;
  const source = recording.snapshots;
  const afterId = argumentsAfterId(entry);
  const handled = handledExceptionIds(entry);
  return <div className="flex flex-col gap-4">
    <header className="flex flex-col gap-1">
      <p className="font-medium text-zinc-100">{node.label}</p>
      <InvocationSelector tree={recording.tree} invocationIds={node.invocationIds} selectedId={selectedId} onSelect={selectInvocation} />
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-xs">
        <dt className="text-zinc-500">Status</dt><dd>{invocation.status}</dd>
        <dt className="text-zinc-500">Duration</dt><dd>{formatDuration(durationNs(invocation))}</dd>
      </dl>
    </header>
    <div key={selectedId} className="contents">
    <Section title="Definition">
      <DefinitionView workspaceId={workspaceId} symbol={entry.symbol} />
    </Section>
    <Section title="Input">
      <SnapshotView source={source} id={invocation.inputSnapshotId} empty="Arguments were not captured." />
    </Section>
    {invocation.status === "raised"
      ? <Section title="Raised exception"><ExceptionView source={source} id={invocation.exceptionSnapshotId} /></Section>
      : <Section title="Output">
        <SnapshotView source={source} id={invocation.outputSnapshotId}
          empty={invocation.status === "returned" ? "The return value was not captured." : "No value was returned."} />
      </Section>}
    {handled.length > 0 && <Section title="Handled exceptions">
      {handled.map(id => <div key={id} className="rounded border border-zinc-800 p-2"><ExceptionView source={source} id={id} /></div>)}
    </Section>}
    {invocation.status !== "running" && invocation.status !== "incomplete" && <Section title="Changed arguments">
      <ArgumentChanges source={source} beforeId={invocation.inputSnapshotId} afterId={afterId} />
    </Section>}
    <Section title="Branches (prototype)">
      <BranchesView workspaceId={workspaceId} symbol={entry.symbol} events={entry.events} />
    </Section>
    <Section title="Source">
      <SourceViewer workspaceId={workspaceId} symbol={entry.symbol} markLine={exitEvent(entry)?.line} />
    </Section>
    </div>
  </div>;
}
