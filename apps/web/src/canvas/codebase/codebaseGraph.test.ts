import { describe, expect, it } from "vitest";
import type { Symbol as CodeSymbol } from "@codeflow/contracts";
import type { ImportGraph, StaticCall } from "../../api/codebase";
import { moduleNodeId, projectCodebase } from "./codebaseGraph";
import { layoutCodebase } from "./layout";

const sym = (path: string, qualifiedName: string, startLine: number, kind: CodeSymbol["kind"] = "function"): CodeSymbol => ({
  id: `py:${path}::${qualifiedName}`, revisionId: "r", language: "python", name: qualifiedName.split(".").at(-1)!,
  qualifiedName, kind, filePath: path, startLine, endLine: startLine + 2,
});
const symbols = [
  sym("orders/checkout.py", "<module>", 1, "module"), sym("orders/checkout.py", "checkout", 10),
  sym("orders/pricing.py", "<module>", 1, "module"), sym("orders/pricing.py", "add_tax", 38), sym("orders/pricing.py", "price_order", 43),
  sym("orders/pricing.py", "subtotal", 16), sym("orders/pricing.py", "price_order.<locals>.<lambda>", 44),
];
const imports: ImportGraph = {
  modules: [
    { path: "orders/checkout.py", moduleId: "py:orders/checkout.py::<module>@1", symbolCount: 1 },
    { path: "orders/pricing.py", moduleId: "py:orders/pricing.py::<module>@1", symbolCount: 4 },
  ],
  imports: [{ sourcePath: "orders/checkout.py", targetPath: "orders/pricing.py", line: 7 }, { sourcePath: "orders/checkout.py", targetPath: "gone.py", line: 8 }],
};
const call = (caller: string, callee: string, count = 1): StaticCall => ({ callerId: caller, calleeId: callee, count, lines: [1], provenance: "statically_inferred" });
const calls = [
  call("py:orders/pricing.py::price_order", "py:orders/pricing.py::subtotal"),
  call("py:orders/pricing.py::price_order", "py:orders/pricing.py::add_tax", 2),
  call("py:orders/checkout.py::checkout", "py:orders/pricing.py::price_order"),
];

describe("projectCodebase", () => {
  it("draws collapsed modules with import edges only", () => {
    const graph = projectCodebase(imports, calls, symbols, new Set());
    expect(graph.nodes.map(n => [n.kind, n.label])).toEqual([["module", "orders/checkout.py"], ["module", "orders/pricing.py"]]);
    expect(graph.edges).toEqual([{ id: "import:module:orders/checkout.py->module:orders/pricing.py", kind: "import", source: moduleNodeId("orders/checkout.py"), target: moduleNodeId("orders/pricing.py"), count: 1 }]);
  });

  it("opens a module into its definitions in source order, with calls between drawn ends", () => {
    const graph = projectCodebase(imports, calls, symbols, new Set(["orders/pricing.py"]));
    const inside = graph.nodes.filter(n => n.kind === "symbol");
    expect(inside.map(n => n.label)).toEqual(["subtotal", "add_tax", "price_order"]);
    expect(inside.every(n => n.kind === "symbol" && n.parentId === moduleNodeId("orders/pricing.py"))).toBe(true);
    expect(graph.edges.filter(e => e.kind === "call").map(e => [e.target.split("::")[1], e.count])).toEqual([["subtotal", 1], ["add_tax", 2]]);
  });

  it("draws calls across two open modules", () => {
    const graph = projectCodebase(imports, calls, symbols, new Set(["orders/pricing.py", "orders/checkout.py"]));
    expect(graph.edges.some(e => e.id === "call:py:orders/checkout.py::checkout->py:orders/pricing.py::price_order")).toBe(true);
  });
});

describe("layoutCodebase", () => {
  it("places modules along imports and definitions inside their open module", async () => {
    const graph = projectCodebase(imports, calls, symbols, new Set(["orders/pricing.py"]));
    const layout = await layoutCodebase(graph);
    const checkout = layout.get(moduleNodeId("orders/checkout.py"))!, pricing = layout.get(moduleNodeId("orders/pricing.py"))!;
    expect(checkout.x).toBeLessThan(pricing.x);
    const sub = layout.get("py:orders/pricing.py::subtotal")!;
    expect(sub.x).toBeGreaterThanOrEqual(0);
    expect(sub.x + sub.width).toBeLessThanOrEqual(pricing.width);
    expect(sub.y + sub.height).toBeLessThanOrEqual(pricing.height);
    expect(pricing.height).toBeGreaterThan(checkout.height);
  });
});
