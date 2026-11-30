import { useStaleness } from "./staleness";

/** Warns when files the recording ran have changed since, so source and docs may not match it. */
export function StaleSourceBanner() {
  const staleness = useStaleness();
  if (staleness.status !== "stale") return null;
  const { changed, files } = staleness;
  const shown = changed.slice(0, 3).map(path => `${path}${files.get(path) === "missing" ? " (deleted)" : ""}`);
  return <p role="alert" className="mb-2 rounded border border-amber-700 bg-amber-950/40 px-2 py-1 text-xs text-amber-300">
    Source changed since this recording: {shown.join(", ")}{changed.length > 3 ? ` and ${changed.length - 3} more` : ""}.
    Code, documentation and line numbers show the current version.
  </p>;
}
