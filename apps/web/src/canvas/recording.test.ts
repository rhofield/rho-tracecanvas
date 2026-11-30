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
  it("collects embedded source files by path", () => {
    const source = JSON.stringify({ kind: "source", path: "m.py", sha256: "h", content: "x = 1\n" });
    const result = parseRecording(`${recording()}\n${source}`);
    expect(result.sources.get("m.py")).toEqual({ kind: "source", path: "m.py", sha256: "h", content: "x = 1\n" });
    expect(() => parseRecording(`${recording()}\n{"kind":"source","path":"m.py"}`)).toThrow("Line");
  });
  it("rejects malformed records and unsupported versions with useful errors", () => {
    expect(() => parseRecording('{"kind":"invocation"}')).toThrow("Line 1");
    expect(() => parseRecording(recording().replace('1.0.0', '2.0.0'))).toThrow("Unsupported");
    expect(() => parseRecording("bad json")).toThrow("Line 1");
    expect(() => parseRecording("")).toThrow("empty");
  });
});

it("accepts compatible schema versions", () => {
  for (const version of ["1.0.1", "1.1.0"]) expect(parseRecording(recording().replace("1.0.0", version)).run.id).toBe("run");
});
it.each(["invocation", "event"])("rejects mixed-run %s records", kind => {
  const lines = recording().split("\n").map(line => JSON.parse(line));
  const line = lines.find(line => line.kind === kind);
  line[kind].runId = "other-run";
  expect(() => parseRecording(lines.map(line => JSON.stringify(line)).join("\n"))).toThrow("different run");
});
