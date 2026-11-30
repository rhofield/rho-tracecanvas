"""Recorded runs on disk (APP-03).

Each run is a directory ``<runs_dir>/<run id>/`` holding ``run.json`` (the
metadata below) and, once recorded, the agent's ``trace.jsonl``. History
survives server restarts because it is read back from those files.
"""

from __future__ import annotations

import json
import os
import shutil
import tempfile
import threading
from collections.abc import Iterator
from pathlib import Path
from typing import Literal

from rho_tracecanvas_agent.contracts.models import Contract
from rho_tracecanvas_agent.recording import TRACE_FILE

RunState = Literal[
    "queued",
    "running",
    "passed",
    "failed",
    "error",
    "skipped",
    "not_run",
    "timeout",
    "cancelled",
]
ACTIVE_STATES: frozenset[str] = frozenset({"queued", "running"})
META_FILE = "run.json"


class RunRecord(Contract):
    id: str
    workspace_id: str
    test_id: str
    state: RunState
    created_at: float  # Unix seconds
    started_at: float | None = None
    finished_at: float | None = None
    duration_s: float | None = None
    has_trace: bool = False
    trace_bytes: int = 0
    exit_code: int | None = None
    message: str | None = None  # Last lines of pytest output when the run did not pass


class RunNotFound(LookupError):
    pass


def default_rho_tracecanvas_home() -> Path:
    return Path(os.environ.get("RHO_TRACECANVAS_HOME", Path.home() / ".rho-tracecanvas"))


class RunStore:
    def __init__(self, runs_dir: Path) -> None:
        self.runs_dir = Path(runs_dir)
        self.runs_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()

    def run_dir(self, run_id: str) -> Path:
        if not run_id or "/" in run_id or "\\" in run_id or run_id.startswith("."):
            raise RunNotFound(run_id)
        return self.runs_dir / run_id

    def save(self, record: RunRecord) -> RunRecord:
        directory = self.run_dir(record.id)
        directory.mkdir(parents=True, exist_ok=True)
        # Atomic replace so a reader never sees a half-written file.
        with tempfile.NamedTemporaryFile(
            "w", dir=directory, delete=False, suffix=".tmp", encoding="utf-8"
        ) as tmp:
            tmp.write(record.model_dump_json())
        os.replace(tmp.name, directory / META_FILE)
        return record

    def get(self, run_id: str) -> RunRecord:
        path = self.run_dir(run_id) / META_FILE
        try:
            return RunRecord.model_validate(json.loads(path.read_text(encoding="utf-8")))
        except (OSError, ValueError):
            raise RunNotFound(run_id) from None

    def _iter(self) -> Iterator[RunRecord]:
        for directory in self.runs_dir.iterdir():
            if directory.is_dir():
                try:
                    yield self.get(directory.name)
                except RunNotFound:
                    continue

    def list(self, workspace_id: str | None = None) -> list[RunRecord]:
        """Runs newest first, optionally for one workspace."""
        runs = [r for r in self._iter() if workspace_id in (None, r.workspace_id)]
        return sorted(runs, key=lambda r: r.created_at, reverse=True)

    def trace_path(self, run_id: str) -> Path:
        path = self.run_dir(run_id) / TRACE_FILE
        if not path.is_file():
            raise RunNotFound(run_id)
        return path

    def size(self, run_id: str) -> int:
        """Bytes the run occupies on disk."""
        directory = self.run_dir(run_id)
        return sum(f.stat().st_size for f in directory.rglob("*") if f.is_file())

    def delete(self, run_id: str) -> None:
        directory = self.run_dir(run_id)
        if not directory.is_dir():
            raise RunNotFound(run_id)
        shutil.rmtree(directory)
