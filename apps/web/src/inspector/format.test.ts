import { expect, it } from "vitest";
import { formatDuration } from "./format";

it("formats nanosecond durations", () => {
  expect(formatDuration(850n)).toBe("850 ns");
  expect(formatDuration(12_340n)).toBe("12.3 µs");
  expect(formatDuration(2_500_000n)).toBe("2.50 ms");
  expect(formatDuration(3_000_000_000n)).toBe("3.00 s");
  expect(formatDuration(undefined)).toBe("unknown");
});
