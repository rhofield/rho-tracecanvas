import { describe, expect, it } from "vitest";
import { parseRecording } from "../canvas/recording";
import { traceFromCalls } from "../canvas/graph/testTrace";
import { snapshotLineId, TraceSnapshotSource } from "./snapshots";

const snapshot = (id: string, value: unknown = { type: "int", value: 1 }) =>
  ({ kind: "snapshot", snapshot: { id, type: "int", representation: "1", encoding: "json", value, truncated: false, redacted: false } });
const jsonl = (extra: unknown[]) => [...traceFromCalls([{ id: "root", fn: "test" }]), ...extra].map(line => JSON.stringify(line)).join("\n");

describe("lazy snapshot loading", () => {
  it("indexes snapshot lines by id without parsing them", () => {
    expect(snapshotLineId(JSON.stringify(snapshot("snap-\"1\"")))).toBe("snap-\"1\"");
    expect(snapshotLineId('{"kind":"event","snapshot":{"id":"x"}}')).toBeUndefined();
  });

  it("defers parsing and validation until a snapshot is requested", async () => {
    const { snapshots } = parseRecording(jsonl([snapshot("snap-1"), { ...snapshot("snap-2"), snapshot: { id: "snap-2" } }]));
    expect(snapshots.size).toBe(2);
    expect(snapshots.has("snap-1") && snapshots.has("snap-2")).toBe(true);
    await expect(snapshots.load("snap-1")).resolves.toMatchObject({ id: "snap-1", representation: "1" });
    expect(() => snapshots.get("snap-2")).toThrow("invalid snapshot record");
    expect(() => snapshots.get("missing")).toThrow("not recorded");
  });

  it("caches parsed snapshots", () => {
    const source = new TraceSnapshotSource("t");
    source.addRaw("a", 3, JSON.stringify(snapshot("a")));
    expect(source.get("a")).toBe(source.get("a"));
  });

  it("still accepts snapshot lines written in another key order", () => {
    const reordered = { snapshot: snapshot("snap-9").snapshot, kind: "snapshot" };
    expect(parseRecording(jsonl([reordered])).snapshots.get("snap-9").id).toBe("snap-9");
  });

  it("gives each import its own source key", () => {
    expect(parseRecording(jsonl([])).snapshots.key).not.toBe(parseRecording(jsonl([])).snapshots.key);
  });
});
