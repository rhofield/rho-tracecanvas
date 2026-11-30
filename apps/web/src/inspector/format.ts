import type { Invocation } from "@rho-tracecanvas/contracts";

/** Wall-clock duration of an invocation, or undefined while it has no end time. */
export function durationNs(invocation: Invocation): bigint | undefined {
  if (invocation.endTimeNs === undefined) return undefined;
  try { return BigInt(invocation.endTimeNs) - BigInt(invocation.startTimeNs); }
  catch { return undefined; }
}

/** Human-readable duration: ns, µs, ms or s with three significant digits. */
export function formatDuration(ns: bigint | undefined): string {
  if (ns === undefined) return "unknown";
  if (ns < 0n) return "unknown";
  if (ns < 1000n) return `${ns} ns`;
  const value = Number(ns);
  for (const [unit, scale] of [["µs", 1e3], ["ms", 1e6]] as const) {
    if (value < scale * 1000) return `${(value / scale).toPrecision(3)} ${unit}`;
  }
  return `${(value / 1e9).toPrecision(3)} s`;
}
