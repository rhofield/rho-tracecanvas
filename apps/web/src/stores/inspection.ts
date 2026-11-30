import { create } from "zustand";
import type { Recording } from "../canvas/recording";
import type { WorkflowNode } from "../canvas/graph/projection";

interface InspectionState {
  /** The recording shown on the canvas, whose values the inspector reads. */
  recording?: Recording;
  /** The selected workflow node. */
  node?: WorkflowNode;
  /** Which of the node's invocations is inspected; the first one by default. */
  invocationId?: string;
  setRecording: (recording: Recording | undefined) => void;
  select: (node: WorkflowNode | undefined) => void;
  selectInvocation: (invocationId: string) => void;
}

export const useInspectionStore = create<InspectionState>((set) => ({
  setRecording: (recording) => set({ recording, node: undefined, invocationId: undefined }),
  select: (node) => set((s) => s.node === node ? {} : { node, invocationId: node?.invocationIds[0] }),
  selectInvocation: (invocationId) => set((s) => s.node?.invocationIds.includes(invocationId) ? { invocationId } : {}),
}));
