"""Launch pytest in the target project's interpreter.

Arguments are always passed as a list (never through a shell). A subprocess is
not a sandbox: the target's tests run with the user's permissions.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path

from codeflow_agent.discovery import agent_pythonpath, plugin_args
from codeflow_agent.pytest_plugin import RESULT_FILE
from codeflow_agent.recording import TRACE_FILE


@dataclass(frozen=True)
class PytestResult:
    exit_code: int | None
    stdout: str
    stderr: str
    duration_s: float
    timed_out: bool = False

    @property
    def output(self) -> str:
        return self.stdout + self.stderr


def pytest_command(python: str, args: Sequence[str]) -> list[str]:
    return [python, "-m", "pytest", "-p", "no:cacheprovider", *plugin_args(), *args]


def pytest_env(extra: Mapping[str, str] | None = None) -> dict[str, str]:
    env = dict(os.environ)
    existing = env.get("PYTHONPATH")
    env["PYTHONPATH"] = (
        agent_pythonpath() + os.pathsep + existing if existing else agent_pythonpath()
    )
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    if extra:
        env.update(extra)
    return env


def run_pytest(
    project_root: Path,
    args: Sequence[str],
    python: str = sys.executable,
    timeout: float | None = None,
    env: Mapping[str, str] | None = None,
) -> PytestResult:
    start = time.monotonic()
    try:
        proc = subprocess.run(
            pytest_command(python, args),
            cwd=project_root,
            env=pytest_env(env),
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        return PytestResult(
            exit_code=None,
            stdout=_text(exc.stdout),
            stderr=_text(exc.stderr),
            duration_s=time.monotonic() - start,
            timed_out=True,
        )
    return PytestResult(proc.returncode, proc.stdout, proc.stderr, time.monotonic() - start)


def _text(value: str | bytes | None) -> str:
    if value is None:
        return ""
    return value.decode(errors="replace") if isinstance(value, bytes) else value


TestOutcome = str  # "passed" | "failed" | "skipped" | "error" | "timeout" | "not_run"


@dataclass(frozen=True)
class TestRunResult:
    """Outcome of running one test in a subprocess."""

    node_id: str
    outcome: TestOutcome
    output_dir: Path
    process: PytestResult
    phases: dict[str, dict[str, object]]
    trace_path: Path | None = None


def _outcome(phases: dict[str, dict[str, object]]) -> TestOutcome:
    if not phases:
        return "not_run"
    for when in ("setup", "teardown"):
        if phases.get(when, {}).get("outcome") == "failed":
            return "error"
    call = phases.get("call")
    if call is None:
        return "skipped" if phases.get("setup", {}).get("outcome") == "skipped" else "error"
    return str(call["outcome"])


def run_test(
    project_root: Path,
    node_id: str,
    output_dir: Path,
    python: str = sys.executable,
    timeout: float | None = 300.0,
    env: Mapping[str, str] | None = None,
    run_id: str | None = None,
    extra_args: Sequence[str] = (),
) -> TestRunResult:
    """Run exactly one pytest node id with recording enabled (TRACE-02)."""
    if not node_id or node_id.startswith("-") or "\n" in node_id:
        raise ValueError(f"Invalid test node id: {node_id!r}")
    output_dir.mkdir(parents=True, exist_ok=True)
    for stale in (RESULT_FILE, TRACE_FILE):
        (output_dir / stale).unlink(missing_ok=True)
    process = run_pytest(
        project_root,
        [
            "--codeflow-record",
            f"--codeflow-output={output_dir}",
            *([f"--codeflow-run-id={run_id}"] if run_id else []),
            *extra_args,
            "-q",
            "--",
            node_id,
        ],
        python=python,
        timeout=timeout,
        env=env,
    )
    phases: dict[str, dict[str, object]] = {}
    result_file = output_dir / RESULT_FILE
    if result_file.exists():
        payload = json.loads(result_file.read_text(encoding="utf-8"))
        for test in payload["tests"]:
            if test["nodeId"] == node_id:
                phases = test["phases"]
    outcome = "timeout" if process.timed_out else _outcome(phases)
    trace = output_dir / TRACE_FILE
    return TestRunResult(
        node_id, outcome, output_dir, process, phases, trace if trace.exists() else None
    )
