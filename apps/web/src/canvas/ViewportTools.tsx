import { Controls, MiniMap } from "@xyflow/react";

/** Viewport navigation never unlocks editing of the recorded workflow. */
export function ViewportTools() {
  return <>
    <Controls showInteractive={false} aria-label="Workflow viewport controls" />
    <MiniMap pannable zoomable ariaLabel="Workflow overview" />
  </>;
}
