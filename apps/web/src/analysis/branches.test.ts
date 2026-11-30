import { expect, it } from "vitest";
import type { TraceEvent } from "@codeflow/contracts";
import type { BranchPoint } from "../api/symbols";
import { evidenceLines, inferBranches } from "./branches";

const point: BranchPoint = {
  id: "p", symbolId: "s", kind: "if", line: 2,
  arms: [{ label: "if x", startLine: 3, endLine: 4 }, { label: "else", startLine: 6, endLine: 7 }],
};
const noElse: BranchPoint = { ...point, id: "q", arms: [{ label: "if y", startLine: 9, endLine: 9 }, { label: "(no else)", startLine: null, endLine: null }] };
const event = (type: TraceEvent["type"], line?: number) => ({ type, line } as TraceEvent);

it("collects return, unwind and exception lines", () => {
  expect(evidenceLines([event("call", 1), event("exception", 6), event("return", 7), event("unwind")]))
    .toEqual([{ line: 6, type: "exception" }, { line: 7, type: "return" }]);
});

it("marks the arm containing recorded evidence and leaves the rest unknown", () => {
  const [taken, unknown] = inferBranches([point, noElse], [{ line: 7, type: "return" }]);
  expect(taken).toMatchObject({ armIndex: 1, evidence: { line: 7 } });
  expect(unknown.armIndex).toBeUndefined();
});
