import { describe, expect, it } from "vitest";
import type { ImportGraph } from "../../api/codebase";
import { globToRegExp, hiddenMatcher, pathTree, toggleHidden, withoutHidden } from "./visibility";

const imports: ImportGraph = {
  modules: ["app/main.py", "app/db/models.py", "tests/test_main.py", "app/db/migrations/0001.py"].map(path => ({ path, moduleId: path, symbolCount: 1 })),
  imports: [
    { sourcePath: "app/main.py", targetPath: "app/db/models.py", line: 1 },
    { sourcePath: "tests/test_main.py", targetPath: "app/main.py", line: 1 },
  ],
};

describe("globToRegExp", () => {
  it.each([
    ["*_test.py", "pkg/a_test.py", true],
    ["*.py", "pkg/a.py", true],
    ["tests/**", "tests/unit/test_a.py", true],
    ["tests/**", "pkg/tests/test_a.py", false],
    ["**/migrations", "app/db/migrations", true],
    ["migrations/", "app/db/migrations", true],
    ["app/*.py", "app/db/models.py", false],
    ["?.py", "ab.py", false],
  ])("%s on %s is %s", (glob, path, matches) => {
    expect(globToRegExp(glob)!.test(path)).toBe(matches);
  });
  it("ignores blanks and comments", () => {
    expect(globToRegExp("  ")).toBeUndefined();
    expect(globToRegExp("# note")).toBeUndefined();
  });
});

describe("hiding", () => {
  it("hides a file, everything under a folder, and anything matched by a pattern", () => {
    const isHidden = hiddenMatcher({ paths: new Set(["app/db"]), patterns: ["test_*.py"] });
    expect(imports.modules.map(m => isHidden(m.path))).toEqual([false, true, true, true]);
  });

  it("drops hidden modules and every import that touches one", () => {
    const graph = withoutHidden(imports, { paths: new Set(["tests"]), patterns: [] });
    expect(graph.modules.map(m => m.path)).toEqual(["app/main.py", "app/db/models.py", "app/db/migrations/0001.py"]);
    expect(graph.imports).toEqual([imports.imports[0]]);
    expect(withoutHidden(imports, { paths: new Set(), patterns: [] })).toBe(imports);
  });

  it("unticking a folder replaces entries under it; ticking it again shows them all", () => {
    const hidden = toggleHidden(new Set(["app/db/models.py"]), "app");
    expect([...hidden]).toEqual(["app"]);
    expect([...toggleHidden(hidden, "app")]).toEqual([]);
  });
});

it("builds a folders-first tree with file counts", () => {
  const tree = pathTree(imports.modules.map(m => m.path));
  expect(tree.map(e => e.name)).toEqual(["app", "tests"]);
  const app = tree[0];
  expect(app.kind === "folder" && app.files).toBe(3);
  expect(app.kind === "folder" && app.children.map(c => c.name)).toEqual(["db", "main.py"]);
});
