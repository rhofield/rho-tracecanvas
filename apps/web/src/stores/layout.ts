import { create } from "zustand";

interface LayoutState {
  inspectorOpen: boolean;
  toggleInspector: () => void;
}

export const useLayoutStore = create<LayoutState>((set) => ({
  inspectorOpen: true,
  toggleInspector: () => set((s) => ({ inspectorOpen: !s.inspectorOpen })),
}));
