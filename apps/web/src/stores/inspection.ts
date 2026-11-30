import { create } from "zustand";
import type { Recording } from "../canvas/recording";
import type { WorkflowNode } from "../canvas/graph/projection";

interface InspectionState {
  /** The recording shown on the canvas, whose values the inspector reads. */
  recording?: Recording;
  /** The selected workflow node. */
  node?: WorkflowNode;
  setRecording: (recording: Recording | undefined) => void;
  select: (node: WorkflowNode | undefined) => void;
}

export const useInspectionStore = create<InspectionState>((set) => ({
  setRecording: (recording) => set({ recording, node: undefined }),
  select: (node) => set((s) => s.node === node ? {} : { node }),
}));
