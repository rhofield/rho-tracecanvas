import type { Symbol as CodeSymbol, TraceEvent } from "@codeflow/contracts";
import { evidenceLines, inferBranches } from "../analysis/branches";
import { useBranches, useStaticIndex } from "../api/symbols";

interface Props { workspaceId?: string; symbol?: CodeSymbol; events: TraceEvent[]; }

const evidenceText = { return: "returned", unwind: "unwound", exception: "raised" } as Record<string, string>;

/** Prototype: the function's conditional branches, with the arm the recording shows it took. */
export function BranchesView({ workspaceId, symbol, events }: Props) {
  const index = useStaticIndex(workspaceId).data;
  const match = symbol && index ? index.correlate(symbol) : undefined;
  const current = match && match.status !== "missing" ? match : undefined;
  const query = useBranches(workspaceId, current?.symbol.id);
  if (!symbol || !workspaceId) return null;
  if (!current) return <p className="text-xs text-zinc-500">Branches need the definition in the current source.</p>;
  if (query.isPending) return <p role="status" className="text-xs text-zinc-500">Indexing branches…</p>;
  if (query.isError) return <p role="alert" className="text-xs text-red-400">{query.error.message}</p>;
  if (query.data.length === 0) return <p className="text-xs text-zinc-500">No conditional branches.</p>;
  // Line numbers only line up with the recording when the definition has not moved.
  const inferred = inferBranches(query.data, current.status === "exact" ? evidenceLines(events) : []);
  return <div className="flex flex-col gap-2">
    {current.status === "moved" && <p role="note" className="text-xs text-amber-400">Source changed since recording; taken arms cannot be inferred.</p>}
    <ul className="flex flex-col gap-2">{inferred.map(({ point, armIndex, evidence }) =>
      <li key={point.id} aria-label={`${point.kind} at line ${point.line}`} className="text-xs">
        <p className="text-zinc-500">Line {point.line} · {point.kind}</p>
        <ul className="ml-2 border-l border-zinc-800 pl-2">{point.arms.map((arm, index) =>
          <li key={index} className={index === armIndex ? "text-emerald-300" : "text-zinc-400"}>
            <span className="font-mono">{arm.label}</span>
            {arm.startLine !== null && <span className="text-zinc-600"> {arm.startLine}–{arm.endLine}</span>}
            {index === armIndex && evidence && <span> · taken ({evidenceText[evidence.type]} at line {evidence.line})</span>}
          </li>)}
        </ul>
        {armIndex === undefined && <p className="text-zinc-600">Path not recorded.</p>}
      </li>)}
    </ul>
  </div>;
}
