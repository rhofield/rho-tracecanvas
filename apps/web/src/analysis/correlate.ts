import type { Symbol as CodeSymbol } from "@rho-tracecanvas/contracts";

/**
 * How a recorded symbol relates to the current static definition.
 * - exact: same id and the same lines as when it was recorded.
 * - moved: the definition still exists but its lines changed since recording.
 * - missing: nothing in the current source matches.
 */
export type Correlation =
  | { status: "exact" | "moved"; symbol: CodeSymbol }
  | { status: "missing" };

/** Recorder ids add `@<line>` for lambdas; the part before it names the definition. */
const baseId = (id: string) => id.replace(/@\d+$/, "");

export class StaticIndex {
  readonly byId = new Map<string, CodeSymbol>();
  readonly byBaseId = new Map<string, CodeSymbol[]>();

  constructor(readonly symbols: CodeSymbol[]) {
    for (const symbol of symbols) {
      this.byId.set(symbol.id, symbol);
      const base = baseId(symbol.id);
      this.byBaseId.set(base, [...(this.byBaseId.get(base) ?? []), symbol]);
    }
  }

  get(id: string) { return this.byId.get(id); }

  correlate(recorded: CodeSymbol): Correlation {
    const same = this.byId.get(recorded.id);
    if (same) {
      const unchanged = same.startLine === recorded.startLine && same.endLine === recorded.endLine;
      return { status: unchanged ? "exact" : "moved", symbol: same };
    }
    // A lambda whose line moved: pick the nearest definition with the same qualified name.
    const candidates = this.byBaseId.get(baseId(recorded.id)) ?? [];
    const nearest = [...candidates].sort((a, b) =>
      Math.abs(a.startLine - recorded.startLine) - Math.abs(b.startLine - recorded.startLine))[0];
    return nearest ? { status: "moved", symbol: nearest } : { status: "missing" };
  }
}
