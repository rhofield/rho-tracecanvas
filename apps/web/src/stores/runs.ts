import { create } from "zustand";

interface RunViewState {
  /** Run whose recording the canvas shows. */
  openRunId?: string;
  /** Run started from the test explorer; opened on the canvas once it finishes. */
  awaitingRunId?: string;
  openRun: (runId: string | undefined) => void;
  awaitRun: (runId: string | undefined) => void;
}

export const useRunView = create<RunViewState>(set => ({
  openRunId: undefined,
  awaitingRunId: undefined,
  openRun: runId => set({ openRunId: runId }),
  awaitRun: runId => set({ awaitingRunId: runId }),
}));
