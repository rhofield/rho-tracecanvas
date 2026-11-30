"""Discover the pytest tests of a target project (TRACE-01).

Collection imports the project's test modules, so it executes project code.
Only call this for a workspace the user has trusted.
"""

from __future__ import annotations

import json
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

import codeflow_agent

# pytest exit codes: 0 ok, 5 no tests collected; anything else is a failure.
_EXIT_OK = 0
_EXIT_NO_TESTS = 5


class DiscoveryError(RuntimeError):
    """pytest could not collect the project's tests."""

    def __init__(self, message: str, output: str = "") -> None:
        super().__init__(message)
        self.output = output


@dataclass(frozen=True)
class DiscoveredTest:
    node_id: str
    name: str
    file_path: str
    line: int | None
    markers: tuple[str, ...] = field(default_factory=tuple)


def agent_pythonpath() -> str:
    """Directory that makes ``codeflow_agent`` importable in a target interpreter."""
    return str(Path(codeflow_agent.__file__).resolve().parents[1])


def plugin_args() -> list[str]:
    # Block the entry-point registration (if the agent is installed in the target
    # environment) so loading the module explicitly never registers it twice.
    return ["-p", "no:codeflow", "-p", "codeflow_agent.pytest_plugin"]


def discover_tests(
    project_root: Path, python: str = sys.executable, timeout: float = 120.0
) -> list[DiscoveredTest]:
    from codeflow_agent.runner import run_pytest  # runner imports this module

    with tempfile.TemporaryDirectory(prefix="codeflow-collect-") as tmp:
        out = Path(tmp) / "collected.json"
        result = run_pytest(
            project_root,
            ["--collect-only", "-q", f"--codeflow-collect-output={out}"],
            python=python,
            timeout=timeout,
        )
        if result.timed_out:
            raise DiscoveryError(f"Test discovery timed out after {timeout}s", result.output)
        if result.exit_code == _EXIT_NO_TESTS:
            return []
        if result.exit_code != _EXIT_OK or not out.exists():
            raise DiscoveryError(
                f"pytest collection failed with exit code {result.exit_code}", result.output
            )
        payload = json.loads(out.read_text(encoding="utf-8"))
    return [
        DiscoveredTest(
            node_id=t["nodeId"],
            name=t["name"],
            file_path=t["filePath"],
            line=t["line"],
            markers=tuple(t["markers"]),
        )
        for t in payload["tests"]
    ]
