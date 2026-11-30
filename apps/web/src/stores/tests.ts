import { create } from "zustand";

interface TestSelectionState {
  /** pytest node id of the test chosen in the test explorer. */
  selectedTestId?: string;
  selectTest: (nodeId: string | undefined) => void;
}

export const useTestSelection = create<TestSelectionState>(set => ({
  selectedTestId: undefined,
  selectTest: nodeId => set({ selectedTestId: nodeId }),
}));
