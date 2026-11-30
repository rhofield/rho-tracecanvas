"""Launch pytest in the target project's interpreter.

Arguments are always passed as a list (never through a shell). A subprocess is
not a sandbox: the target's tests run with the user's permissions.
"""

from __future__ import annotations

import json
import os
import signal
import subprocess
import sys
import threading
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path

from rho_tracecanvas_agent.discovery import agent_pythonpath, plugin_args
from rho_tracecanvas_agent.pytest_plugin import RESULT_FILE
from rho_tracecanvas_agent.recording import TRACE_FILE


@dataclass(frozen=True)
class PytestResult:
    exit_code: int | None
    stdout: str
    stderr: str
    duration_s: float
    timed_out: bool = False
    cancelled: bool = False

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


# After an interrupt, pytest gets this long to finish writing results and traces.
INTERRUPT_GRACE_S = 5.0
_POLL_S = 0.1


def _signal_group(proc: subprocess.Popen[str], sig: int) -> None:
    """Signal pytest and any processes it started (they share its session)."""
    try:
        if os.name == "posix":
            os.killpg(proc.pid, sig)
        elif sig == signal.SIGINT:
            proc.send_signal(signal.CTRL_BREAK_EVENT)  # type: ignore[attr-defined]
        else:
            proc.kill()
    except (ProcessLookupError, PermissionError, OSError):
        pass


def _stop(proc: subprocess.Popen[str], grace_s: float) -> tuple[str, str]:
    """Interrupt like Ctrl-C so pytest can save a partial trace, then kill what is left."""
    _signal_group(proc, signal.SIGINT)
    try:
        return proc.communicate(timeout=grace_s)
    except subprocess.TimeoutExpired:
        _signal_group(proc, signal.SIGKILL if os.name == "posix" else signal.SIGTERM)
        return proc.communicate()


def run_pytest(
    project_root: Path,
    args: Sequence[str],
    python: str = sys.executable,
    timeout: float | None = None,
    env: Mapping[str, str] | None = None,
    cancel: threading.Event | None = None,
    grace_s: float = INTERRUPT_GRACE_S,
) -> PytestResult:
    """Run pytest; stop it when ``timeout`` seconds pass or ``cancel`` is set."""
    start = time.monotonic()
    proc = subprocess.Popen(
        pytest_command(python, args),
        cwd=project_root,
        env=pytest_env(env),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        start_new_session=os.name == "posix",
        creationflags=getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0),
    )
    stdout, stderr = "", ""
    timed_out = cancelled = False
    try:
        while True:
            try:
                stdout, stderr = proc.communicate(timeout=_POLL_S)
                break
            except subprocess.TimeoutExpired:
                if cancel is not None and cancel.is_set():
                    cancelled = True
                elif timeout is not None and time.monotonic() - start >= timeout:
                    timed_out = True
                else:
                    continue
                stdout, stderr = _stop(proc, grace_s)
                break
    except BaseException:
        _signal_group(proc, signal.SIGKILL if os.name == "posix" else signal.SIGTERM)
        proc.wait()
        raise
    return PytestResult(
        exit_code=None if (timed_out or cancelled) else proc.returncode,
        stdout=_text(stdout),
        stderr=_text(stderr),
        duration_s=time.monotonic() - start,
        timed_out=timed_out,
        cancelled=cancelled,
    )


def _text(value: str | bytes | None) -> str:
    if value is None:
        return ""
    return value.decode(errors="replace") if isinstance(value, bytes) else value


TestOutcome = str  # passed | failed | skipped | error | timeout | cancelled | not_run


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
    cancel: threading.Event | None = None,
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
            "--rho-tracecanvas-record",
            f"--rho-tracecanvas-output={output_dir}",
            *([f"--rho-tracecanvas-run-id={run_id}"] if run_id else []),
            *extra_args,
            "-q",
            "--",
            node_id,
        ],
        python=python,
        timeout=timeout,
        env=env,
        cancel=cancel,
    )
    phases: dict[str, dict[str, object]] = {}
    result_file = output_dir / RESULT_FILE
    if result_file.exists():
        payload = json.loads(result_file.read_text(encoding="utf-8"))
        for test in payload["tests"]:
            if test["nodeId"] == node_id:
                phases = test["phases"]
    if process.cancelled:
        outcome = "cancelled"
    elif process.timed_out:
        outcome = "timeout"
    else:
        outcome = _outcome(phases)
    trace = output_dir / TRACE_FILE
    return TestRunResult(
        node_id, outcome, output_dir, process, phases, trace if trace.exists() else None
    )
