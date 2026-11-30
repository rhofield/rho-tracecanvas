"""Record tests in the background and keep their history (APP-03).

Runs execute one at a time on a worker thread, in the workspace's own
interpreter, through the agent's ``run_test``. Only trusted workspaces may run.
"""

from __future__ import annotations

import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from codeflow_agent.runner import run_test
from codeflow_server.storage.runs import ACTIVE_STATES, RunRecord, RunStore
from codeflow_server.workspaces import Workspace

OUTPUT_TAIL_LINES = 40
DEFAULT_TIMEOUT_S = 300.0


def _tail(text: str, lines: int = OUTPUT_TAIL_LINES) -> str | None:
    kept = text.strip().splitlines()[-lines:]
    return "\n".join(kept) or None


class RunService:
    def __init__(self, store: RunStore) -> None:
        self.store = store
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="codeflow-run")
        self._recover_interrupted()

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
        self, workspace: Workspace, test_id: str, timeout_s: float = DEFAULT_TIMEOUT_S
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
        self._executor.submit(self._execute, workspace, record, timeout_s)
        return record

    def _execute(self, workspace: Workspace, record: RunRecord, timeout_s: float) -> None:
        started = time.time()
        self.store.save(record.model_copy(update={"state": "running", "started_at": started}))
        out_dir = self.store.run_dir(record.id)
        try:
            result = run_test(
                Path(workspace.root),
                record.test_id,
                out_dir,
                python=workspace.python,
                timeout=timeout_s,
                run_id=record.id,
                extra_args=[f"--codeflow-workspace-id={workspace.id}"],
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
                    "message": None if result.outcome == "passed" else _tail(result.process.output),
                }
            )
        )

    def shutdown(self) -> None:
        self._executor.shutdown(wait=False, cancel_futures=True)
