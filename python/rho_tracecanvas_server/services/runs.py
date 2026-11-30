"""Record tests in the background and keep their history (APP-03).

Runs execute one at a time on a worker thread, in the workspace's own
interpreter, through the agent's ``run_test``. Only trusted workspaces may run.
"""

from __future__ import annotations

import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from rho_tracecanvas_agent.runner import run_test
from rho_tracecanvas_server.storage.retention import RetentionPolicy, apply_retention
from rho_tracecanvas_server.storage.runs import ACTIVE_STATES, RunNotFound, RunRecord, RunStore
from rho_tracecanvas_server.workspaces import Workspace

OUTPUT_TAIL_LINES = 40
DEFAULT_TIMEOUT_S = 300.0


def _tail(text: str, lines: int = OUTPUT_TAIL_LINES) -> str | None:
    kept = text.strip().splitlines()[-lines:]
    return "\n".join(kept) or None


class RunAlreadyFinished(RuntimeError):
    pass


class RunStillActive(RuntimeError):
    pass


class RunService:
    def __init__(
        self,
        store: RunStore,
        default_timeout_s: float = DEFAULT_TIMEOUT_S,
        retention: RetentionPolicy | None = None,
    ) -> None:
        self.store = store
        self.default_timeout_s = default_timeout_s
        self.retention = retention or RetentionPolicy()
        self._cancels: dict[str, threading.Event] = {}
        self._lock = threading.Lock()
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="rho-tracecanvas-run")
        self._recover_interrupted()
        self.enforce_retention()

    def _recover_interrupted(self) -> None:
        """A run still marked active at startup belonged to a server that stopped."""
        for record in self.store.list():
            if record.state in ACTIVE_STATES:
                self.store.save(
                    record.model_copy(
                        update={
                            "state": "cancelled",
                            "message": "The server stopped during the run.",
                        }
                    )
                )

    def start(
        self, workspace: Workspace, test_id: str, timeout_s: float | None = None
    ) -> RunRecord:
        if not test_id or test_id.startswith("-") or "\n" in test_id:
            raise ValueError(f"Invalid test node id: {test_id!r}")
        record = self.store.save(
            RunRecord(
                id=f"run-{uuid.uuid4().hex}",
                workspace_id=workspace.id,
                test_id=test_id,
                state="queued",
                created_at=time.time(),
            )
        )
        cancel = threading.Event()
        with self._lock:
            self._cancels[record.id] = cancel
        timeout = timeout_s if timeout_s is not None else self.default_timeout_s
        self._executor.submit(self._execute, workspace, record, timeout, cancel)
        return record

    def enforce_retention(self) -> list[str]:
        with self._lock:
            return apply_retention(self.store, self.retention)

    def delete(self, run_id: str) -> None:
        with self._lock:
            if self.store.get(run_id).state in ACTIVE_STATES:
                raise RunStillActive(run_id)
            self.store.delete(run_id)

    def clear(self, workspace_id: str) -> list[str]:
        """Delete every finished run of a workspace."""
        with self._lock:
            removed = []
            for record in self.store.list(workspace_id):
                if record.state not in ACTIVE_STATES:
                    try:
                        self.store.delete(record.id)
                        removed.append(record.id)
                    except RunNotFound:
                        continue
            return removed

    def cancel(self, run_id: str) -> RunRecord:
        """Stop a queued or running run; pytest is interrupted, then killed if it lingers."""
        with self._lock:
            event = self._cancels.get(run_id)
            record = self.store.get(run_id)
            if event is None or record.state not in ACTIVE_STATES:
                raise RunAlreadyFinished(run_id)
            event.set()
            if record.state == "queued":
                # Never started: final now. The worker skips it when its turn comes.
                record = self.store.save(
                    record.model_copy(update={"state": "cancelled", "finished_at": time.time()})
                )
                self._cancels.pop(run_id, None)
        return record

    def _execute(
        self, workspace: Workspace, record: RunRecord, timeout_s: float, cancel: threading.Event
    ) -> None:
        with self._lock:
            if cancel.is_set():
                return
            started = time.time()
            self.store.save(record.model_copy(update={"state": "running", "started_at": started}))
        try:
            self._record(workspace, record, timeout_s, cancel, started)
        finally:
            with self._lock:
                self._cancels.pop(record.id, None)
            self.enforce_retention()

    def _record(
        self,
        workspace: Workspace,
        record: RunRecord,
        timeout_s: float,
        cancel: threading.Event,
        started: float,
    ) -> None:
        out_dir = self.store.run_dir(record.id)
        try:
            result = run_test(
                Path(workspace.root),
                record.test_id,
                out_dir,
                python=workspace.python,
                timeout=timeout_s,
                run_id=record.id,
                extra_args=[f"--rho-tracecanvas-workspace-id={workspace.id}"],
                cancel=cancel,
            )
        except Exception as exc:  # the run must always end in a final state
            self.store.save(
                record.model_copy(
                    update={
                        "state": "error",
                        "started_at": started,
                        "finished_at": time.time(),
                        "message": f"{type(exc).__name__}: {exc}",
                    }
                )
            )
            return
        trace = result.trace_path
        message = None if result.outcome == "passed" else _tail(result.process.output)
        if result.outcome == "timeout":
            message = f"Stopped after the {timeout_s:g} s timeout.\n{message or ''}".strip()
        self.store.save(
            record.model_copy(
                update={
                    "state": result.outcome,
                    "started_at": started,
                    "finished_at": time.time(),
                    "duration_s": result.process.duration_s,
                    "has_trace": trace is not None,
                    "trace_bytes": trace.stat().st_size if trace else 0,
                    "exit_code": result.process.exit_code,
                    "message": message,
                }
            )
        )

    def shutdown(self) -> None:
        self._executor.shutdown(wait=False, cancel_futures=True)
