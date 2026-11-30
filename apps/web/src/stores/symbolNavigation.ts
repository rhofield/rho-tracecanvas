import { create } from "zustand";

interface SymbolNavigationState {
  /** Symbols visited in the symbol browser, most recent last. */
  history: string[];
  open: (symbolId: string) => void;
  back: () => void;
  close: () => void;
}

export const useSymbolNavigation = create<SymbolNavigationState>((set) => ({
  history: [],
  open: (symbolId) => set((s) => s.history.at(-1) === symbolId ? s : { history: [...s.history, symbolId] }),
  back: () => set((s) => ({ history: s.history.slice(0, -1) })),
  close: () => set({ history: [] }),
}));
