import type { SnapshotSource } from "./snapshots";
import { useSnapshot } from "./snapshots";
import { ValueTree } from "./ValueTree";

interface Frame { filePath: string; line: number; function: string; project: boolean; }

interface ExceptionNode {
  type: string;
  kind: "exception";
  module?: string;
  message?: string | null;
  args?: unknown;
  traceback?: Frame[];
  location?: Frame;
  cause?: { type: string; message?: string | null };
}

const isException = (value: unknown): value is ExceptionNode =>
  typeof value === "object" && value !== null && (value as { kind?: string }).kind === "exception";

const where = (frame: Frame) => `${frame.filePath}:${frame.line}`;

function title(type: string, module: string | undefined, message: string | null | undefined) {
  const name = module && module !== "builtins" ? `${module}.${type}` : type;
  return { name, message: message ?? undefined };
}

/** Renders an exception snapshot: type, message, origin, cause, traceback and args. */
export function ExceptionDetails({ value }: { value: unknown }) {
  if (!isException(value)) return <ValueTree value={value} />;
  const { name, message } = title(value.type, value.module, value.message);
  const frames = value.traceback ?? [];
  return <div className="flex flex-col gap-2 text-xs">
    <p className="font-mono text-red-300">
      <span className="font-semibold">{name}</span>
      {message !== undefined ? `: ${message}` : <span className="text-zinc-500"> (message not captured)</span>}
    </p>
    {value.location && <p className="text-zinc-400">Raised at <span className="font-mono">{where(value.location)}</span> in <span className="font-mono">{value.location.function}</span></p>}
    {value.cause && <p className="text-zinc-400">Caused by <span className="font-mono text-red-300">{value.cause.type}{value.cause.message ? `: ${value.cause.message}` : ""}</span></p>}
    {frames.length > 0 && <details open>
      <summary className="cursor-pointer text-zinc-400">Traceback ({frames.length} frame{frames.length === 1 ? "" : "s"}, most recent last)</summary>
      <ol aria-label="Traceback" className="mt-1 flex flex-col gap-0.5 font-mono">
        {frames.map((frame, i) => <li key={i} className={frame.project ? "text-zinc-200" : "text-zinc-500"} title={frame.project ? undefined : "Outside the project"}>
          {frame.function} <span className="text-zinc-500">{where(frame)}</span>
        </li>)}
      </ol>
    </details>}
    {value.args !== undefined && <details>
      <summary className="cursor-pointer text-zinc-400">Arguments</summary>
      <ValueTree value={value.args} />
    </details>}
  </div>;
}

/** Loads an exception snapshot on demand. */
export function ExceptionView({ source, id }: { source?: SnapshotSource; id?: string }) {
  const query = useSnapshot(source, id);
  if (!id) return <p className="text-zinc-500">The exception was not captured.</p>;
  if (query.isPending) return <p role="status" className="text-zinc-500">Loading exception…</p>;
  if (query.isError) return <p role="alert" className="text-red-400">{query.error.message}</p>;
  return <ExceptionDetails value={query.data.value} />;
}
