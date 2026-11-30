import type { DiscoveredTest } from "../api/tests";

/**
 * Space-separated terms must all match the node id (file, class, name and parameters)
 * or a marker; `mark:` restricts a term to markers, as in `mark:slow`.
 */
export function searchTests(tests: DiscoveredTest[], query: string): DiscoveredTest[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return tests;
  return tests.filter(test => terms.every(term => {
    const markers = test.markers.map(m => m.toLowerCase());
    if (term.startsWith("mark:")) return markers.includes(term.slice(5));
    return test.nodeId.toLowerCase().includes(term) || markers.some(m => m.includes(term));
  }));
}

export function groupByFile(tests: DiscoveredTest[]): [string, DiscoveredTest[]][] {
  const groups = new Map<string, DiscoveredTest[]>();
  for (const test of tests) groups.set(test.filePath, [...groups.get(test.filePath) ?? [], test]);
  return [...groups];
}

/** The test's label within its file: `Class::name[param]`. */
export function testLabel(test: DiscoveredTest): string {
  return test.nodeId.split("::").slice(1).join("::") || test.name;
}
