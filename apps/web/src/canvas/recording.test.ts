import { describe, expect, it } from "vitest";
import { parseRecording } from "./recording";
import { traceFromCalls } from "./graph/testTrace";

const recording = () => traceFromCalls([{ id: "root", fn: "test" }, { id: "child", fn: "work", parent: "root" }]).map(line => JSON.stringify(line)).join("\n");
describe("recording import", () => {
  it("reconstructs a real schema-compatible JSONL recording", () => {
    const result = parseRecording(recording());
    expect(result.tree.roots[0].children[0].symbol?.name).toBe("work");
    expect(result.run.testId).toBe("t");
  });
  it("rejects malformed records and unsupported versions with useful errors", () => {
    expect(() => parseRecording('{"kind":"invocation"}')).toThrow("Line 1");
    expect(() => parseRecording(recording().replace('1.0.0', '2.0.0'))).toThrow("Unsupported");
    expect(() => parseRecording("bad json")).toThrow("Line 1");
    expect(() => parseRecording("")).toThrow("empty");
  });
});
