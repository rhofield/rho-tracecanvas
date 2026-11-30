import { create } from "zustand";

export type CanvasView = "replay" | "codebase";

interface LayoutState {
  inspectorOpen: boolean;
  toggleInspector: () => void;
  showInspector: () => void;
  /** What the canvas shows: a recorded test replay, or the static codebase. */
  canvasView: CanvasView;
  setCanvasView: (view: CanvasView) => void;
}

export const useLayoutStore = create<LayoutState>((set) => ({
  inspectorOpen: true,
  toggleInspector: () => set((s) => ({ inspectorOpen: !s.inspectorOpen })),
  showInspector: () => set({ inspectorOpen: true }),
  canvasView: "replay",
  setCanvasView: (canvasView) => set({ canvasView }),
}));
