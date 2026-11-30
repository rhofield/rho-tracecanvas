import type { TraceEvent } from "@rho-tracecanvas/contracts";
import type { BranchPoint } from "../api/symbols";

export interface Evidence { line: number; type: TraceEvent["type"]; }
/**
 * - covered: the trace lists every line the call ran, so each arm is taken or not.
 * - evidence: only return/unwind/exception lines are known; untouched arms are unknown.
 */
export type Coverage = "covered" | "evidence";
export interface InferredBranch { point: BranchPoint; taken: Set<number>; coverage: Coverage; reached: boolean; evidence?: Evidence; }

/** Lines a trace records inside a call: where it returned, unwound or saw an exception. */
export function evidenceLines(events: TraceEvent[]): Evidence[] {
  return events
    .filter(e => (e.type === "return" || e.type === "unwind" || e.type === "exception") && typeof e.line === "number")
    .map(e => ({ line: e.line!, type: e.type }));
}

/** Every line the call executed, when the agent recorded it on the exit event. */
export function executedLines(events: TraceEvent[]): Set<number> | undefined {
  const exit = [...events].reverse().find(e => e.type === "return" || e.type === "unwind");
  const lines = exit?.metadata?.linesExecuted;
  return Array.isArray(lines) ? new Set(lines.filter((n): n is number => typeof n === "number")) : undefined;
}

const inArm = (line: number, arm: BranchPoint["arms"][number]) =>
  arm.startLine !== null && arm.endLine !== null && line >= arm.startLine && line <= arm.endLine;

/**
 * With executed lines, an arm ran if any of its lines ran; an implicit
 * `(no else)` arm ran when its branch point was reached but no other arm was.
 * Without them, an arm ran if a recorded exit/exception line falls inside it
 * and nothing proves the other arms were skipped.
 */
export function inferBranches(points: BranchPoint[], evidence: Evidence[], executed?: Set<number>): InferredBranch[] {
  return points.map(point => {
    if (executed) {
      const taken = new Set<number>();
      point.arms.forEach((arm, index) => { if ([...executed].some(line => inArm(line, arm))) taken.add(index); });
      const reached = executed.has(point.line);
      const implicit = point.arms.findIndex(arm => arm.startLine === null);
      if (reached && taken.size === 0 && implicit >= 0) taken.add(implicit);
      return { point, taken, coverage: "covered", reached };
    }
    for (const [index, arm] of point.arms.entries()) {
      const hit = evidence.find(e => inArm(e.line, arm));
      if (hit) return { point, taken: new Set([index]), coverage: "evidence", reached: true, evidence: hit };
    }
    return { point, taken: new Set(), coverage: "evidence", reached: false };
  });
}
