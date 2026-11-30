import { useCallback, useEffect, useState, type RefObject } from "react";

const EXPANDED = "data-canvas-expanded";

/** The element a canvas control enlarges: its view panel, or the canvas itself outside the app shell. */
export function fullscreenTarget(from: Element | null): Element | null {
  return from?.closest("[data-canvas-fullscreen]") ?? from?.closest(".react-flow") ?? null;
}

/**
 * Fullscreen for the panel holding `ref`. The panel always fills the window
 * (so it works where the browser refuses real fullscreen, e.g. embedded views)
 * and also asks the browser for fullscreen. Escape or the control leaves.
 * `onChange` runs after entering or leaving.
 */
export function useCanvasFullscreen(ref: RefObject<Element | null>, onChange?: () => void) {
  const [active, setActive] = useState(false);
  const leave = useCallback(() => {
    fullscreenTarget(ref.current)?.removeAttribute(EXPANDED);
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
    setActive(false);
  }, [ref]);
  const toggle = useCallback(() => {
    const target = fullscreenTarget(ref.current);
    if (!target) return;
    if (target.hasAttribute(EXPANDED)) { leave(); return; }
    target.setAttribute(EXPANDED, "");
    setActive(true);
    void target.requestFullscreen?.().catch(() => undefined);
  }, [ref, leave]);
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") leave(); };
    // Escape in real fullscreen is handled by the browser; follow it out.
    const onFullscreen = () => { if (!document.fullscreenElement) leave(); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFullscreen);
    };
  }, [active, leave]);
  // Unmounting (e.g. switching views) never leaves a panel stuck over the app.
  useEffect(() => () => { fullscreenTarget(ref.current)?.removeAttribute(EXPANDED); }, [ref]);
  useEffect(() => { onChange?.(); }, [active, onChange]);
  return { active, toggle };
}
