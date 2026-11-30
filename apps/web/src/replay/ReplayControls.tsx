import type { ExecutionRun } from "@rho-tracecanvas/contracts";
import { atEnd, REPLAY_SPEEDS } from "./reducer";
import type { ReplayDispatch, ReplayState } from "./useReplay";

const button = "rounded px-2 py-1 text-sm hover:bg-zinc-800 disabled:opacity-40 disabled:hover:bg-transparent";

/** Playback controls; every action only moves the cursor over recorded events. */
export function ReplayControls({ state, dispatch, run }: { state: ReplayState; dispatch: ReplayDispatch; run: ExecutionRun }) {
  const total = state.timeline.events.length;
  const end = atEnd(state);
  const last = state.execution.lastEvent;
  const hasException = state.timeline.events.some(event => event.type === "exception");
  return <div role="toolbar" aria-label="Replay controls" className="flex flex-wrap items-center gap-1 text-zinc-200">
    <button type="button" className={button} onClick={() => dispatch({ type: "restart" })} disabled={state.cursor === 0}>Restart</button>
    <button type="button" className={button} onClick={() => dispatch({ type: "stepBackOut" })} disabled={state.cursor === 0}>Back out</button>
    <button type="button" className={button} onClick={() => dispatch({ type: "stepBackOver" })} disabled={state.cursor === 0}>Back over</button>
    <button type="button" className={button} onClick={() => dispatch({ type: "stepBackward" })} disabled={state.cursor === 0}>Step back</button>
    {state.playing
      ? <button type="button" className={button} onClick={() => dispatch({ type: "pause" })}>Pause</button>
      : <button type="button" className={button} onClick={() => dispatch({ type: "play" })} disabled={!total}>{end && total ? "Replay" : "Play"}</button>}
    <button type="button" className={button} onClick={() => dispatch({ type: "stepForward" })} disabled={end}>Step into</button>
    <button type="button" className={button} onClick={() => dispatch({ type: "stepOver" })} disabled={end}>Step over</button>
    <button type="button" className={button} onClick={() => dispatch({ type: "stepOut" })} disabled={end}>Step out</button>
    <button type="button" className={button} onClick={() => dispatch({ type: "jumpToException" })} disabled={!hasException}>Next exception</button>
    <button type="button" className={button} onClick={() => dispatch({ type: "jumpToEnd" })} disabled={end}>Jump to end</button>
    <input type="range" aria-label="Replay timeline" className="mx-2 min-w-40 flex-1 accent-blue-400" min={0} max={total} step={1} list={`${state.runId}-exceptions`}
      value={state.cursor} disabled={!total} aria-valuetext={`Event ${state.cursor} of ${total}`}
      onChange={event => dispatch({ type: "seek", cursor: Number(event.target.value) })} />
    <datalist id={`${state.runId}-exceptions`}>
      {state.timeline.events.flatMap((event, index) => event.type === "exception" ? [<option key={index} value={index + 1} />] : [])}
    </datalist>
    <label className="text-xs text-zinc-400">Speed
      <select className="ml-1 rounded bg-zinc-900 px-1 text-zinc-200" value={state.speed}
        onChange={event => dispatch({ type: "setSpeed", speed: Number(event.target.value) })}>
        {REPLAY_SPEEDS.map(speed => <option key={speed} value={speed}>{speed}×</option>)}
      </select>
    </label>
    <output aria-label="Replay position" className="ml-2 text-xs text-zinc-400">
      Event {state.cursor} / {total}{last ? ` · ${last.type}` : ""}
    </output>
    {end && total > 0 && <output aria-label="Test result" className={`ml-2 text-xs ${run.status === "passed" ? "text-green-400" : "text-red-400"}`}>
      Finished: {run.status}
    </output>}
  </div>;
}

