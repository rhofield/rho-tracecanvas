import { useCallback, useRef } from "react";
import { ControlButton, Controls, MiniMap, useReactFlow } from "@xyflow/react";
import { useCanvasFullscreen } from "./viewport/fullscreen";
import { useLayoutStore } from "../stores/layout";

export interface ViewportToolsProps {
  /** Whether any node has been dragged away from the automatic layout. */
  moved?: boolean;
  /** Put every dragged node back; offered only when given. */
  onResetLayout?: () => void;
}

/** Viewport navigation, plus putting dragged nodes back; the recorded workflow itself is never editable. */
export function ViewportTools({ moved = false, onResetLayout }: ViewportToolsProps) {
  const { fitView } = useReactFlow();
  const anchor = useRef<HTMLSpanElement>(null);
  // The canvas changes size on entering or leaving fullscreen; frame it again once it has.
  // React Flow measures its new size asynchronously, so wait a moment rather than a single frame.
  const refit = useCallback(() => { setTimeout(() => { void fitView({ duration: 200 }); }, 80); }, [fitView]);
  const fullscreen = useCanvasFullscreen(anchor, refit);
  const minimapOpen = useLayoutStore(s => s.minimapOpen);
  const toggleMinimap = useLayoutStore(s => s.toggleMinimap);
  return <>
    <span ref={anchor} hidden />
    <Controls showInteractive={false} aria-label="Workflow viewport controls">
      <ControlButton aria-label={fullscreen.active ? "Exit fullscreen" : "Fullscreen"}
        title={fullscreen.active ? "Exit fullscreen (Esc)" : "Fullscreen"} aria-pressed={fullscreen.active} onClick={fullscreen.toggle}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d={fullscreen.active ? "M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" : "M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4"} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </ControlButton>
      <ControlButton aria-label={minimapOpen ? "Hide minimap" : "Show minimap"} title={minimapOpen ? "Hide minimap" : "Show minimap"}
        aria-pressed={minimapOpen} onClick={toggleMinimap}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" /><rect x="8" y="8" width="4" height="3" fill="currentColor" opacity={minimapOpen ? 1 : 0.35} /></svg>
      </ControlButton>
      {onResetLayout && <ControlButton aria-label="Reset layout" title={moved ? "Reset layout: put moved nodes back" : "Reset layout (nothing moved)"}
        disabled={!moved} onClick={() => {
          onResetLayout();
          // Let the reset positions render before framing them.
          requestAnimationFrame(() => { void fitView({ duration: 200 }); });
        }}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8a5 5 0 1 0 1.6-3.7M3 2.5v3h3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </ControlButton>}
    </Controls>
    {/* Small enough not to cover the nodes in its corner. */}
    {minimapOpen && <MiniMap pannable zoomable ariaLabel="Workflow overview" style={{ width: 140, height: 96 }} />}
  </>;
}
