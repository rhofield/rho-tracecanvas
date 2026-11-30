"""``sys.settrace`` recorder for synchronous project-level calls.

Each call to a function in a project source file becomes an ``Invocation``
whose parent is the nearest enclosing *recorded* invocation, so calls made
through excluded code (stdlib callbacks, third-party wrappers) still attach to
the project caller.

Scope (plan section 7.3): one thread, synchronous calls. Generators and
coroutines are recorded once, marked ``incomplete`` with an ``unsupported``
reason, and their bodies are not traced.
"""

from __future__ import annotations

import dis
import inspect
import sys
import threading
import time
from dataclasses import dataclass, field
from types import CodeType, FrameType, TracebackType
from typing import Any

from codeflow_agent.contracts import (
    EventRecord,
    Invocation,
    InvocationRecord,
    InvocationStatus,
    SnapshotRecord,
    Symbol,
    SymbolKind,
    SymbolRecord,
    TraceEvent,
    TraceEventType,
    TraceRecord,
    ValueSnapshot,
)
from codeflow_agent.serialization import Snapshotter
from codeflow_agent.tracing.source_filter import SourceFilter

WORKING_TREE_REVISION = "working-tree"

_SUSPENDABLE = {
    inspect.CO_GENERATOR: "generator",
    inspect.CO_COROUTINE: "coroutine",
    inspect.CO_ASYNC_GENERATOR: "async_generator",
    inspect.CO_ITERABLE_COROUTINE: "coroutine",
}


# Approximate JSON size of one event/invocation/symbol record (snapshots are
# measured exactly). Used to enforce the trace size limit without serializing
# every record twice.
RECORD_OVERHEAD_BYTES = 300


@dataclass(frozen=True)
class RecordingLimits:
    """Whole-trace limits (plan 7.4). Proposed defaults, not benchmarked."""

    max_events: int = 100_000
    max_trace_bytes: int = 100 * 1024 * 1024


DEFAULT_RECORDING_LIMITS = RecordingLimits()


@dataclass(frozen=True)
class Truncation:
    reason: str  # "max_events" | "max_trace_bytes"
    limit: int
    at_sequence: int


class _LimitReached(Exception):
    def __init__(self, reason: str, limit: int) -> None:
        self.reason = reason
        self.limit = limit


def _now() -> str:
    return str(time.time_ns())


@dataclass
class _Active:
    """An invocation in progress. Turned into a frozen ``Invocation`` when it ends."""

    id: str
    symbol_id: str
    parent_id: str | None
    frame: FrameType
    start_ns: str
    fields: dict[str, Any] = field(default_factory=dict)
    # Snapshot of the most recent exception seen in this frame.
    exception_snapshot_id: str | None = None
    # The argument objects and their snapshot at entry, to detect in-place mutation.
    arguments: dict[str, object] = field(default_factory=dict)
    arguments_value: Any = None
    # Line numbers this frame executed, from ``line`` trace events (branch coverage).
    lines: set[int] = field(default_factory=set)


class Recorder:
    """Records project-level calls of the current thread between ``start`` and ``stop``."""

    def __init__(
        self,
        run_id: str,
        source_filter: SourceFilter,
        revision_id: str = WORKING_TREE_REVISION,
        snapshotter: Snapshotter | None = None,
        limits: RecordingLimits = DEFAULT_RECORDING_LIMITS,
    ) -> None:
        self.run_id = run_id
        self.limits = limits
        self.truncation: Truncation | None = None
        self.estimated_bytes = 0
        self.snapshotter = snapshotter or Snapshotter()
        self.source_filter = source_filter
        self.revision_id = revision_id
        self.records: list[TraceRecord] = []
        self.thread_id = str(threading.get_ident())
        self._symbols: dict[CodeType, str] = {}
        # Relative path -> filename of every file a recorded symbol came from.
        self.source_files: dict[str, str] = {}
        self._stack: list[_Active] = []
        self._suspendables: dict[int, FrameType] = {}
        self._exceptions: dict[int, tuple[BaseException, str]] = {}
        self._sequence = 0
        self._invocations = 0
        self._previous_trace: Any = None
        self._active = False
        self.failure: str | None = None

    # -- lifecycle ---------------------------------------------------------

    def start(self) -> None:
        if self._active:
            raise RuntimeError("Recorder already started")
        self._previous_trace = sys.gettrace()
        self._active = True
        sys.settrace(self._trace_call)

    def stop(self) -> None:
        if not self._active:
            return
        sys.settrace(self._previous_trace)
        self._active = False
        self._suspendables.clear()
        self._exceptions.clear()
        # Anything still open never returned while we were watching.
        while self._stack:
            self._finish(self._stack.pop(), "incomplete")

    def __enter__(self) -> Recorder:
        self.start()
        return self

    def __exit__(self, *exc: object) -> None:
        self.stop()

    # -- record helpers ----------------------------------------------------

    def _emit_event(
        self,
        type_: TraceEventType,
        active: _Active,
        *,
        line: int | None = None,
        snapshot_id: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> None:
        if self.truncation is None and self._sequence >= self.limits.max_events:
            raise _LimitReached("max_events", self.limits.max_events)
        self._charge(RECORD_OVERHEAD_BYTES)
        self._sequence += 1
        self.records.append(
            EventRecord(
                event=TraceEvent(
                    id=f"evt-{self._sequence}",
                    run_id=self.run_id,
                    sequence=self._sequence,
                    timestamp_ns=_now(),
                    type=type_,
                    invocation_id=active.id,
                    symbol_id=active.symbol_id,
                    parent_invocation_id=active.parent_id,
                    line=line,
                    snapshot_id=snapshot_id,
                    metadata=metadata,
                )
            )
        )

    def _finish(self, active: _Active, status: InvocationStatus) -> None:
        self._charge(RECORD_OVERHEAD_BYTES)
        self.records.append(
            InvocationRecord(
                invocation=Invocation(
                    id=active.id,
                    run_id=self.run_id,
                    symbol_id=active.symbol_id,
                    parent_invocation_id=active.parent_id,
                    start_time_ns=active.start_ns,
                    end_time_ns=_now(),
                    status=status,
                    thread_id=self.thread_id,
                    **active.fields,
                )
            )
        )

    def _symbol_id(self, code: CodeType) -> str:
        symbol_id = self._symbols.get(code)
        if symbol_id is not None:
            return symbol_id
        path = self.source_filter.relative_path(code.co_filename)
        self.source_files.setdefault(path, code.co_filename)
        qualname = code.co_qualname
        symbol_id = f"py:{path}::{qualname}"
        if "<" in qualname:  # lambdas and comprehensions are not unique by name
            symbol_id += f"@{code.co_firstlineno}"
        self._charge(RECORD_OVERHEAD_BYTES)
        lines = [ln for _, _, ln in code.co_lines() if ln is not None]
        self.records.append(
            SymbolRecord(
                symbol=Symbol(
                    id=symbol_id,
                    revision_id=self.revision_id,
                    language="python",
                    name=code.co_name,
                    qualified_name=qualname,
                    kind=_kind(code),
                    file_path=path,
                    start_line=code.co_firstlineno,
                    end_line=max(lines, default=code.co_firstlineno),
                )
            )
        )
        self._symbols[code] = symbol_id
        return symbol_id

    # -- trace callbacks ---------------------------------------------------

    def _trace_call(self, frame: FrameType, event: str, arg: Any) -> Any:
        if self.failure is not None or self.truncation is not None:
            return None
        try:
            return self._on_call(frame, event, arg)
        except _LimitReached as limit:
            return self._truncate(limit)
        except Exception as exc:
            return self._fail(exc)

    def _trace_local(self, frame: FrameType, event: str, arg: Any) -> Any:
        if self.failure is not None or self.truncation is not None:
            return None
        try:
            return self._on_local(frame, event, arg)
        except _LimitReached as limit:
            return self._truncate(limit)
        except Exception as exc:
            return self._fail(exc)

    def _fail(self, exc: Exception) -> None:
        # A bug in the recorder must not break the test being recorded: stop
        # recording and leave open invocations to be marked incomplete.
        self.failure = f"{type(exc).__name__}: {exc}"
        sys.settrace(self._previous_trace)

    def _truncate(self, limit: _LimitReached) -> None:
        # Stop recording; what was captured so far stays valid and invocations
        # still open are closed as incomplete by stop().
        self.truncation = Truncation(limit.reason, limit.limit, self._sequence)
        sys.settrace(self._previous_trace)

    def _charge(self, size: int) -> None:
        if self.truncation is not None:
            return  # closing records written after truncation are not limited
        if self.estimated_bytes + size > self.limits.max_trace_bytes:
            raise _LimitReached("max_trace_bytes", self.limits.max_trace_bytes)
        self.estimated_bytes += size

    def _on_call(self, frame: FrameType, event: str, arg: Any) -> Any:
        if event != "call" or not self.source_filter.includes(frame.f_code.co_filename):
            return None
        code = frame.f_code
        unsupported = next(
            (name for flag, name in _SUSPENDABLE.items() if code.co_flags & flag), None
        )
        if unsupported is not None:
            self._record_unsupported(frame, unsupported)
            return None
        self._invocations += 1
        active = _Active(
            id=f"inv-{self._invocations}",
            symbol_id=self._symbol_id(code),
            parent_id=self._stack[-1].id if self._stack else None,
            frame=frame,
            start_ns=_now(),
        )
        # Snapshot now: later in-place mutation must not change the recorded inputs.
        active.arguments = _arguments(frame)
        snapshot = self.snapshotter.arguments(active.arguments)
        inputs = self._keep(snapshot)
        active.arguments_value = snapshot.value
        active.fields["input_snapshot_id"] = inputs
        self._emit_event("call", active, line=code.co_firstlineno, snapshot_id=inputs)
        # Pushed only once fully recorded, so a limit hit above leaves no half invocation.
        self._stack.append(active)
        return self._trace_local

    def _on_local(self, frame: FrameType, event: str, arg: Any) -> Any:
        """Local tracer for a recorded frame.

        ``exception`` events are emitted as they happen (one per frame the
        exception passes through). ``sys.settrace`` has no unwind event and
        reports an escaping exception as ``return`` with ``None``, so the frame's
        last instruction decides: a return opcode means a normal return,
        anything else (``RERAISE``, ``RAISE_VARARGS``, a failing call...) means
        the frame unwound. An exception event not followed by ``unwind`` for the
        same invocation was handled.
        """
        active = self._stack[-1] if self._stack and self._stack[-1].frame is frame else None
        if active is None:
            return None
        if event == "line":
            active.lines.add(frame.f_lineno)
        elif event == "exception":
            exc, tb = arg[1], arg[2]
            snapshot_id = self._exception_snapshot(exc, tb)
            active.exception_snapshot_id = snapshot_id
            self._emit_event(
                "exception",
                active,
                line=frame.f_lineno,
                snapshot_id=snapshot_id,
                metadata={"raisedHere": tb is not None and tb.tb_next is None},
            )
        elif event == "return":
            # Popped only after the closing records are written: if a limit is hit
            # first, stop() still closes this invocation as incomplete.
            unwinding = arg is None and active.exception_snapshot_id and _is_unwinding(frame)
            metadata = self._exit_metadata(active)
            if unwinding:
                self._emit_event(
                    "unwind",
                    active,
                    line=frame.f_lineno,
                    snapshot_id=active.exception_snapshot_id,
                    metadata=metadata,
                )
                active.fields["exception_snapshot_id"] = active.exception_snapshot_id
                status: InvocationStatus = "raised"
            else:
                output = self._snapshot(self.snapshotter.value, arg)
                self._emit_event(
                    "return", active, line=frame.f_lineno, snapshot_id=output, metadata=metadata
                )
                active.fields["output_snapshot_id"] = output
                status = "returned"
            self._stack.pop()
            self._finish(active, status)
            return None
        return self._trace_local

    def _exception_snapshot(self, exc: BaseException, tb: TracebackType | None) -> str:
        # The same exception passes through every frame it unwinds: snapshot it once.
        cached = self._exceptions.get(id(exc))
        if cached is not None and cached[0] is exc:
            return cached[1]
        frames = []
        while tb is not None:
            code = tb.tb_frame.f_code
            frames.append(
                {
                    "filePath": self.source_filter.relative_path(code.co_filename)
                    if self.source_filter.includes(code.co_filename)
                    else code.co_filename,
                    "line": tb.tb_lineno,
                    "function": code.co_qualname,
                    "project": self.source_filter.includes(code.co_filename),
                }
            )
            tb = tb.tb_next
        snapshot_id = self._snapshot(lambda e: self.snapshotter.exception(e, frames), exc)
        self._exceptions[id(exc)] = (exc, snapshot_id)
        return snapshot_id

    def _exit_metadata(self, active: _Active) -> dict[str, Any]:
        metadata = self._mutations(active) or {}
        # Sorted, de-duplicated lines rather than one event per line: enough to
        # tell which branch arms ran without multiplying the event count.
        self._charge(8 * len(active.lines))
        metadata["linesExecuted"] = sorted(active.lines)
        return metadata

    def _mutations(self, active: _Active) -> dict[str, Any] | None:
        """Snapshot the arguments again at exit; recorded only if they changed in place.

        The same argument *objects* are re-read, so rebinding a parameter name
        inside the function is not reported as a change.
        """
        if not active.arguments:
            return None
        after = self.snapshotter.arguments(active.arguments)
        if after.value == active.arguments_value:
            return None
        return {"argumentsAfterSnapshotId": self._keep(after)}

    def _snapshot(self, make: Any, value: Any) -> str:
        return self._keep(make(value))

    def _keep(self, snapshot: ValueSnapshot) -> str:
        self._charge((snapshot.size_bytes or 0) + RECORD_OVERHEAD_BYTES)
        self.records.append(SnapshotRecord(snapshot=snapshot))
        return snapshot.id

    def _record_unsupported(self, frame: FrameType, kind: str) -> None:
        # Resumptions of the same generator fire "call" again; record it once.
        if id(frame) in self._suspendables:
            return
        self._suspendables[id(frame)] = frame  # keeps the id from being reused
        self._invocations += 1
        active = _Active(
            id=f"inv-{self._invocations}",
            symbol_id=self._symbol_id(frame.f_code),
            parent_id=self._stack[-1].id if self._stack else None,
            frame=frame,
            start_ns=_now(),
        )
        self._emit_event("call", active, metadata={"unsupported": kind})
        self._finish(active, "incomplete")


_RETURN_OPCODES = frozenset(
    dis.opmap[name] for name in ("RETURN_VALUE", "RETURN_CONST") if name in dis.opmap
)


def _is_unwinding(frame: FrameType) -> bool:
    """True when a ``return`` trace event is really an exception escaping the frame."""
    code = frame.f_code.co_code
    return frame.f_lasti < 0 or code[frame.f_lasti] not in _RETURN_OPCODES


def _arguments(frame: FrameType) -> dict[str, object]:
    """The frame's parameters (positional, ``*args``, keyword-only, ``**kwargs``) at entry."""
    code = frame.f_code
    names = code.co_varnames
    positional = code.co_argcount
    keyword_only = code.co_kwonlyargcount
    order = list(names[:positional])
    extra = positional + keyword_only
    if code.co_flags & inspect.CO_VARARGS:
        order.append(names[extra])
        extra += 1
    order.extend(names[positional : positional + keyword_only])
    if code.co_flags & inspect.CO_VARKEYWORDS:
        order.append(names[extra])
    local_values = frame.f_locals
    return {name: local_values[name] for name in order if name in local_values}


def _kind(code: CodeType) -> SymbolKind:
    if code.co_name == "<module>":
        return "module"
    parts = code.co_qualname.split(".")
    if len(parts) > 1 and parts[-2] != "<locals>" and code.co_argcount > 0:
        return "method"
    return "function"
