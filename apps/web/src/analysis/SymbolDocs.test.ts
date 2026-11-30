import { expect, it } from "vitest";
import { docSummary } from "./SymbolDocs";

it("summarises a docstring by its first paragraph", () => {
  expect(docSummary("Compute the\n  total.\n\nArgs:\n  items: ...")).toBe("Compute the total.");
  expect(docSummary(undefined)).toBeUndefined();
  expect(docSummary("   ")).toBeUndefined();
  expect(docSummary("x".repeat(10), 5)).toBe("xxxx…");
});
