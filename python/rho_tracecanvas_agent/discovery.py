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

import rho_tracecanvas_agent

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
    """Directory that makes ``rho_tracecanvas_agent`` importable in a target interpreter.

    When TraceCanvas is installed, the package's parent is the tool's whole
    site-packages; putting that on the target's ``PYTHONPATH`` would shadow the
    project's own dependencies. So the agent is mirrored into a directory that
    holds nothing else.
    """
    package = Path(rho_tracecanvas_agent.__file__).resolve().parent
    if (package.parent / "rho_tracecanvas_server").is_dir() and package.parent.name != "python":
        return str(_isolated_agent_dir(package))
    return str(package.parent)


def _isolated_agent_dir(package: Path) -> Path:
    import hashlib
    import shutil

    digest = hashlib.sha256()
    for file in sorted(package.rglob("*.py")):
        digest.update(file.relative_to(package).as_posix().encode())
        digest.update(file.read_bytes())
    target = Path(tempfile.gettempdir()) / f"rho-tracecanvas-agent-{digest.hexdigest()[:16]}"
    if not (target / "rho_tracecanvas_agent" / "__init__.py").exists():
        staging = Path(tempfile.mkdtemp(prefix="rho-tracecanvas-agent-"))
        shutil.copytree(
            package, staging / "rho_tracecanvas_agent", ignore=shutil.ignore_patterns("__pycache__")
        )
        try:
            staging.rename(target)
        except OSError:  # another process won the race; its copy is identical
            shutil.rmtree(staging, ignore_errors=True)
    return target


# Imported by the agent inside the target interpreter.
AGENT_REQUIREMENTS = ("pytest", "pydantic")


class InterpreterNotReady(RuntimeError):
    """The project's interpreter is missing a package the agent needs."""


def check_interpreter(python: str, timeout: float = 30.0) -> None:
    """Fail with an actionable message unless ``python`` can import the agent's requirements."""
    import subprocess

    probe = (
        "import importlib.util, sys\n"
        f"missing = [m for m in {AGENT_REQUIREMENTS!r} if importlib.util.find_spec(m) is None]\n"
        "print(' '.join(missing))\n"
    )
    try:
        result = subprocess.run(
            [python, "-c", probe], capture_output=True, text=True, timeout=timeout, check=False
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise InterpreterNotReady(f"Cannot start the project's Python ({python}): {exc}") from None
    if result.returncode != 0:
        raise InterpreterNotReady(
            f"The project's Python ({python}) failed: {result.stderr.strip()}"
        )
    missing = result.stdout.split()
    if missing:
        raise InterpreterNotReady(
            f"The project's Python ({python}) is missing {', '.join(missing)}. Install "
            f"{' and '.join(missing)} into the project environment (pydantic>=2.7), "
            "or point RHO_TRACECANVAS_PYTHON at an interpreter that has them."
        )


def plugin_args() -> list[str]:
    # Block the entry-point registration (if the agent is installed in the target
    # environment) so loading the module explicitly never registers it twice.
    return ["-p", "no:rho-tracecanvas", "-p", "rho_tracecanvas_agent.pytest_plugin"]


def discover_tests(
    project_root: Path, python: str = sys.executable, timeout: float = 120.0
) -> list[DiscoveredTest]:
    from rho_tracecanvas_agent.runner import run_pytest  # runner imports this module

    with tempfile.TemporaryDirectory(prefix="rho-tracecanvas-collect-") as tmp:
        out = Path(tmp) / "collected.json"
        result = run_pytest(
            project_root,
            ["--collect-only", "-q", f"--rho-tracecanvas-collect-output={out}"],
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
