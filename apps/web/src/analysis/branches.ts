import type { TraceEvent } from "@codeflow/contracts";
import type { BranchPoint } from "../api/symbols";

export interface Evidence { line: number; type: TraceEvent["type"]; }
export interface InferredBranch { point: BranchPoint; armIndex?: number; evidence?: Evidence; }

/** Lines a trace records inside a call: where it returned, unwound or saw an exception. */
export function evidenceLines(events: TraceEvent[]): Evidence[] {
  return events
    .filter(e => (e.type === "return" || e.type === "unwind" || e.type === "exception") && typeof e.line === "number")
    .map(e => ({ line: e.line!, type: e.type }));
}

/**
 * An arm ran if a recorded line falls inside it. Without line events nothing
 * proves an arm was skipped, so arms with no evidence stay unknown.
 */
export function inferBranches(points: BranchPoint[], evidence: Evidence[]): InferredBranch[] {
  return points.map(point => {
    for (const [armIndex, arm] of point.arms.entries()) {
      if (arm.startLine === null || arm.endLine === null) continue;
      const hit = evidence.find(e => e.line >= arm.startLine! && e.line <= arm.endLine!);
      if (hit) return { point, armIndex, evidence: hit };
    }
    return { point };
  });
}
