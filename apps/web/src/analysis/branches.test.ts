import { expect, it } from "vitest";
import type { TraceEvent } from "@rho-tracecanvas/contracts";
import type { BranchPoint } from "../api/symbols";
import { evidenceLines, executedLines, inferBranches } from "./branches";

const point: BranchPoint = {
  id: "p", symbolId: "s", kind: "if", line: 2,
  arms: [{ label: "if x", startLine: 3, endLine: 4 }, { label: "else", startLine: 6, endLine: 7 }],
};
const noElse: BranchPoint = { ...point, id: "q", line: 9, arms: [{ label: "if y", startLine: 9, endLine: 9 }, { label: "(no else)", startLine: null, endLine: null }] };
const event = (type: TraceEvent["type"], line?: number) => ({ type, line } as TraceEvent);

it("collects return, unwind and exception lines", () => {
  expect(evidenceLines([event("call", 1), event("exception", 6), event("return", 7), event("unwind")]))
    .toEqual([{ line: 6, type: "exception" }, { line: 7, type: "return" }]);
});

it("marks the arm containing recorded evidence and leaves the rest unknown", () => {
  const [taken, unknown] = inferBranches([point, noElse], [{ line: 7, type: "return" }]);
  expect([...taken.taken]).toEqual([1]);
  expect(taken.evidence).toEqual({ line: 7, type: "return" });
  expect(unknown.taken.size).toBe(0);
  expect(unknown.coverage).toBe("evidence");
});

it("reads executed lines from the exit event", () => {
  expect(executedLines([event("call", 1), { type: "return", line: 4, metadata: { linesExecuted: [2, 3, 4] } } as unknown as TraceEvent])).toEqual(new Set([2, 3, 4]));
  expect(executedLines([event("return", 4)])).toBeUndefined();
});

it("uses executed lines to mark taken, not-taken and implicit arms", () => {
  const [ifElse, implicit] = inferBranches([point, noElse], [], new Set([2, 6, 7]));
  expect([...ifElse.taken]).toEqual([1]);
  expect(ifElse).toMatchObject({ coverage: "covered", reached: true });
  // Line 9 (the `if y` test) never ran, so that branch point was not reached.
  expect(implicit).toMatchObject({ reached: false });
  expect(implicit.taken.size).toBe(0);
  const [, fellThrough] = inferBranches([point, { ...noElse, line: 8 }], [], new Set([8]));
  expect([...fellThrough.taken]).toEqual([1]);
});
