"""Launch pytest in the target project's interpreter.

Arguments are always passed as a list (never through a shell). A subprocess is
not a sandbox: the target's tests run with the user's permissions.
"""

from __future__ import annotations

import os
import subprocess
import sys
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path

from codeflow_agent.discovery import agent_pythonpath, plugin_args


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
