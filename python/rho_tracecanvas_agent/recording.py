"""Record one pytest test and persist it as a versioned trace file (TRACE-08).

Only the test's *call* phase is recorded; fixture setup and teardown are not
(``metadata.phases`` says so). The run status reflects the pytest outcome and
is independent of individual invocation outcomes, so a test that expects an
exception still ``passed`` while the invocations that raised are ``raised``.
"""

from __future__ import annotations

import hashlib
import os
import platform
import time
import uuid
from collections.abc import Generator
from pathlib import Path
from typing import Any

import pytest

from rho_tracecanvas_agent.contracts import (
    ExecutionRun,
    RunStatus,
    SourceRecord,
    TraceHeader,
    write_trace,
)
from rho_tracecanvas_agent.serialization import Snapshotter
from rho_tracecanvas_agent.serialization.redaction import DEFAULT_REDACTION, RedactionRules
from rho_tracecanvas_agent.tracing.recorder import (
    DEFAULT_RECORDING_LIMITS,
    Recorder,
    RecordingLimits,
)
from rho_tracecanvas_agent.tracing.source_filter import SourceFilter

TRACE_FILE = "trace.jsonl"
RECORDED_PHASES = ["call"]


class TestRecording:
    """pytest plugin object registered by ``--rho-tracecanvas-record``."""

    __test__ = False  # not a test class

    def __init__(
        self,
        output_dir: Path,
        project_root: Path,
        run_id: str | None,
        workspace_id: str,
        limits: RecordingLimits = DEFAULT_RECORDING_LIMITS,
        redaction: RedactionRules = DEFAULT_REDACTION,
    ) -> None:
        self.limits = limits
        self.redaction = redaction
        self.output_dir = output_dir
        self.project_root = project_root
        self.run_id = run_id or f"run-{uuid.uuid4().hex}"
        self.workspace_id = workspace_id
        self.start_ns = str(time.time_ns())
        self.node_id: str | None = None
        self.recorder: Recorder | None = None
        self.outcomes: dict[str, str] = {}
        self.xfail = False

    def pytest_collection_modifyitems(self, items: list[pytest.Item]) -> None:
        if len(items) > 1:
            raise pytest.UsageError(
                f"--rho-tracecanvas-record records one test at a time; {len(items)} were selected"
            )

    @pytest.hookimpl(wrapper=True)
    def pytest_runtest_call(self, item: pytest.Item) -> Generator[None, Any, Any]:
        self.node_id = item.nodeid
        self.recorder = Recorder(
            self.run_id,
            SourceFilter(self.project_root),
            snapshotter=Snapshotter(redaction=self.redaction),
            limits=self.limits,
        )
        self.recorder.start()
        try:
            return (yield)
        finally:
            self.recorder.stop()

    def pytest_runtest_logreport(self, report: pytest.TestReport) -> None:
        self.node_id = self.node_id or report.nodeid
        self.outcomes[report.when] = report.outcome
        self.xfail = self.xfail or hasattr(report, "wasxfail")

    def pytest_sessionfinish(self, session: pytest.Session) -> None:
        if self.node_id is None:
            return  # nothing was selected
        self.output_dir.mkdir(parents=True, exist_ok=True)
        records = self.recorder.records if self.recorder else []
        failure = self.recorder.failure if self.recorder else None
        metadata: dict[str, Any] = {
            "recorder": "sys.settrace",
            "phases": RECORDED_PHASES,
            "outcomes": self.outcomes,
            "agentVersion": _agent_version(),
            "platform": platform.platform(),
            "redaction": {
                "keyPatterns": len(self.redaction.keys),
                "valuePatterns": len(self.redaction.values),
            },
        }
        if failure:
            metadata["recorderFailure"] = failure
        truncation = self.recorder.truncation if self.recorder else None
        if truncation:
            metadata["truncated"] = {
                "reason": truncation.reason,
                "limit": truncation.limit,
                "atSequence": truncation.at_sequence,
            }
        if self.xfail:
            metadata["xfail"] = True
        sources = source_records(self.recorder.source_files) if self.recorder else []
        if self.recorder is not None:
            metadata["sources"] = {s.path: s.sha256 for s in sources}
        header = TraceHeader(
            run=ExecutionRun(
                id=self.run_id,
                workspace_id=self.workspace_id,
                test_id=self.node_id,
                status=self._status(failure or (truncation and truncation.reason)),
                start_time_ns=self.start_ns,
                end_time_ns=str(time.time_ns()),
                python_version=platform.python_version(),
                metadata=metadata,
            )
        )
        # Write then rename, so readers never see a partial trace.
        target = self.output_dir / TRACE_FILE
        partial = target.with_suffix(".partial")
        write_trace(partial, header, [*sources, *records])
        os.replace(partial, target)

    def _status(self, failure: str | None) -> RunStatus:
        if failure or (self.recorder is None and "setup" not in self.outcomes):
            return "incomplete"
        if "failed" in (self.outcomes.get("setup"), self.outcomes.get("teardown")):
            return "error"
        call = self.outcomes.get("call")
        if call == "passed":
            return "passed"
        if call == "failed":
            return "failed"
        return "incomplete"  # skipped, xfailed or never ran


def _agent_version() -> str:
    from rho_tracecanvas_agent import __version__

    return __version__


# Embedded source is capped so a trace of a huge project stays a reasonable size.
MAX_SOURCE_FILE_BYTES = 1024 * 1024
MAX_SOURCE_TOTAL_BYTES = 8 * 1024 * 1024


def source_records(files: dict[str, str]) -> list[SourceRecord]:
    """Hash and text of each recorded source file (STATIC-08).

    Read when the run finishes, so a file edited while the test ran is
    attributed its final contents. Files over the size caps keep their hash but
    not their text.
    """
    records: list[SourceRecord] = []
    total = 0
    for relative, filename in sorted(files.items()):
        try:
            data = Path(filename).read_bytes()
        except OSError:
            continue
        embed = len(data) <= MAX_SOURCE_FILE_BYTES and total + len(data) <= MAX_SOURCE_TOTAL_BYTES
        total += len(data) if embed else 0
        records.append(
            SourceRecord(
                path=relative,
                sha256=hashlib.sha256(data).hexdigest(),
                content=data.decode("utf-8", errors="replace") if embed else None,
            )
        )
    return records
