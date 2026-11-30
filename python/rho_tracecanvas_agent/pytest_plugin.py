"""pytest plugin loaded into the target project's test process.

It talks to the TraceCanvas side through files rather than terminal output, so
nothing depends on parsing pytest's human-readable report.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

COLLECT_FORMAT_VERSION = 1
RESULT_FORMAT_VERSION = 1
RESULT_FILE = "result.json"


def pytest_addoption(parser: pytest.Parser) -> None:
    group = parser.getgroup("rho-tracecanvas")
    group.addoption(
        "--rho-tracecanvas-collect-output",
        metavar="PATH",
        default=None,
        help="Write collected test items as JSON to PATH (used with --collect-only).",
    )
    group.addoption(
        "--rho-tracecanvas-record",
        action="store_true",
        default=False,
        help="Record the selected test's execution.",
    )
    group.addoption(
        "--rho-tracecanvas-output",
        metavar="DIR",
        default=None,
        help="Directory for recording output (required with --rho-tracecanvas-record).",
    )
    group.addoption(
        "--rho-tracecanvas-max-events",
        type=int,
        default=None,
        help="Stop recording after N events.",
    )
    group.addoption(
        "--rho-tracecanvas-max-trace-bytes",
        type=int,
        default=None,
        help="Stop recording when the trace reaches about N bytes.",
    )
    group.addoption(
        "--rho-tracecanvas-redact-key",
        action="append",
        default=[],
        metavar="REGEX",
        help="Redact values stored under names matching REGEX (repeatable).",
    )
    group.addoption(
        "--rho-tracecanvas-redact-value",
        action="append",
        default=[],
        metavar="REGEX",
        help="Redact captured strings matching REGEX (repeatable).",
    )
    group.addoption(
        "--rho-tracecanvas-run-id", metavar="ID", default=None, help="Execution run id."
    )
    group.addoption(
        "--rho-tracecanvas-workspace-id", metavar="ID", default="local", help="Workspace id."
    )


class _ResultCollector:
    """Writes the pytest outcome of each phase to ``result.json``.

    The test outcome is kept separately from individual invocation outcomes: a
    test that expects an exception (``pytest.raises``) still passes.
    """

    def __init__(self, output_dir: Path) -> None:
        self.output_dir = output_dir
        self.tests: dict[str, dict[str, Any]] = {}

    @pytest.hookimpl(trylast=True)
    def pytest_runtest_logreport(self, report: pytest.TestReport) -> None:
        entry = self.tests.setdefault(report.nodeid, {"nodeId": report.nodeid, "phases": {}})
        phase: dict[str, Any] = {"outcome": report.outcome, "durationS": report.duration}
        if report.failed and report.longrepr is not None:
            phase["longrepr"] = str(report.longrepr)
        if hasattr(report, "wasxfail"):
            phase["xfail"] = True
        entry["phases"][report.when] = phase

    def pytest_sessionfinish(self, session: pytest.Session, exitstatus: int) -> None:
        payload = {
            "version": RESULT_FORMAT_VERSION,
            "exitStatus": int(exitstatus),
            "tests": list(self.tests.values()),
        }
        self.output_dir.mkdir(parents=True, exist_ok=True)
        (self.output_dir / RESULT_FILE).write_text(json.dumps(payload), encoding="utf-8")


def pytest_configure(config: pytest.Config) -> None:
    if not config.getoption("rho_tracecanvas_record"):
        return
    output = config.getoption("rho_tracecanvas_output")
    if not output:
        raise pytest.UsageError("--rho-tracecanvas-record requires --rho-tracecanvas-output=DIR")
    config.pluginmanager.register(_ResultCollector(Path(output)), "rho-tracecanvas-results")
    from rho_tracecanvas_agent.recording import TestRecording
    from rho_tracecanvas_agent.serialization.redaction import RedactionConfigError, load_redaction
    from rho_tracecanvas_agent.tracing.recorder import DEFAULT_RECORDING_LIMITS, RecordingLimits

    try:
        redaction = load_redaction(
            Path(config.rootpath),
            keys=config.getoption("rho_tracecanvas_redact_key"),
            values=config.getoption("rho_tracecanvas_redact_value"),
        )
    except RedactionConfigError as exc:
        raise pytest.UsageError(str(exc)) from exc

    limits = RecordingLimits(
        max_events=config.getoption("rho_tracecanvas_max_events")
        or DEFAULT_RECORDING_LIMITS.max_events,
        max_trace_bytes=config.getoption("rho_tracecanvas_max_trace_bytes")
        or DEFAULT_RECORDING_LIMITS.max_trace_bytes,
    )

    config.pluginmanager.register(
        TestRecording(
            output_dir=Path(output),
            project_root=Path(config.rootpath),
            run_id=config.getoption("rho_tracecanvas_run_id"),
            workspace_id=config.getoption("rho_tracecanvas_workspace_id"),
            limits=limits,
            redaction=redaction,
        ),
        "rho-tracecanvas-recording",
    )


def pytest_collection_finish(session: pytest.Session) -> None:
    target = session.config.getoption("rho_tracecanvas_collect_output")
    if not target:
        return
    root = Path(session.config.rootpath)
    tests = []
    for item in session.items:
        rel_path, lineno, _domain = item.location
        tests.append(
            {
                "nodeId": item.nodeid,
                "name": item.name,
                "filePath": Path(rel_path).as_posix(),
                # pytest locations are 0-based; editors and the UI are 1-based.
                "line": lineno + 1 if lineno is not None else None,
                "markers": sorted({m.name for m in item.iter_markers()}),
            }
        )
    payload = {"version": COLLECT_FORMAT_VERSION, "rootDir": str(root), "tests": tests}
    Path(target).write_text(json.dumps(payload), encoding="utf-8")
