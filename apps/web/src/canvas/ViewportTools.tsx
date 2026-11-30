import { ControlButton, Controls, MiniMap, useReactFlow } from "@xyflow/react";

export interface ViewportToolsProps {
  /** Whether any node has been dragged away from the automatic layout. */
  moved?: boolean;
  /** Put every dragged node back; offered only when given. */
  onResetLayout?: () => void;
}

/** Viewport navigation, plus putting dragged nodes back; the recorded workflow itself is never editable. */
export function ViewportTools({ moved = false, onResetLayout }: ViewportToolsProps) {
  const { fitView } = useReactFlow();
  return <>
    <Controls showInteractive={false} aria-label="Workflow viewport controls">
      {onResetLayout && <ControlButton aria-label="Reset layout" title={moved ? "Reset layout: put moved nodes back" : "Reset layout (nothing moved)"}
        disabled={!moved} onClick={() => {
          onResetLayout();
          // Let the reset positions render before framing them.
          requestAnimationFrame(() => { void fitView({ duration: 200 }); });
        }}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8a5 5 0 1 0 1.6-3.7M3 2.5v3h3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </ControlButton>}
    </Controls>
    <MiniMap pannable zoomable ariaLabel="Workflow overview" />
  </>;
}
