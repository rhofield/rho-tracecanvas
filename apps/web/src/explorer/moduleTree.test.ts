import { expect, it } from "vitest";
import type { Symbol as CodeSymbol } from "@rho-tracecanvas/contracts";
import { buildModuleTree, isTestSymbol, type DirEntry, type FileEntry } from "./moduleTree";

const sym = (filePath: string, qualifiedName: string, kind: CodeSymbol["kind"], startLine: number, parent?: string): CodeSymbol => ({
  id: `py:${filePath}::${qualifiedName}`, revisionId: "working-tree", language: "python",
  name: qualifiedName.split(".").at(-1)!, qualifiedName, kind, filePath, startLine, endLine: startLine + 1,
  parentSymbolId: parent ?? `py:${filePath}::<module>@1`,
});
const mod = (filePath: string): CodeSymbol => ({ ...sym(filePath, "<module>", "module", 1), id: `py:${filePath}::<module>@1`, parentSymbolId: undefined });

const symbols = [
  mod("shop/cart.py"), sym("shop/cart.py", "Cart", "class", 3),
  sym("shop/cart.py", "Cart.total", "method", 9, "py:shop/cart.py::Cart"),
  sym("shop/cart.py", "Cart.add", "method", 5, "py:shop/cart.py::Cart"),
  sym("shop/cart.py", "helper", "function", 1),
  mod("tests/test_cart.py"), sym("tests/test_cart.py", "test_total", "function", 4),
  mod("main.py"), mod("shop/__init__.py"),
];

it("nests directories, modules, classes and methods in source order", () => {
  const tree = buildModuleTree(symbols);
  expect(tree.map(e => e.name)).toEqual(["shop", "tests", "main.py"]);
  const shop = tree[0] as DirEntry;
  expect(shop.children.map(e => e.name)).toEqual(["__init__.py", "cart.py"]);
  const cart = shop.children[1] as FileEntry;
  expect(cart.symbols.map(s => s.symbol.name)).toEqual(["helper", "Cart"]);
  expect(cart.symbols[1].children.map(s => s.symbol.name)).toEqual(["add", "total"]);
  expect(((tree[1] as DirEntry).children[0] as FileEntry).isTest).toBe(true);
});

it("recognises pytest-style test definitions only in test files", () => {
  expect(isTestSymbol(sym("tests/test_cart.py", "test_total", "function", 1))).toBe(true);
  expect(isTestSymbol(sym("tests/test_cart.py", "TestCart", "class", 1))).toBe(true);
  expect(isTestSymbol(sym("shop/cart.py", "test_total", "function", 1))).toBe(false);
  expect(isTestSymbol(sym("tests/test_cart.py", "helper", "function", 1))).toBe(false);
});
