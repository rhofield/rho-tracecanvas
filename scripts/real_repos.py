"""Record tests from real open-source projects and check the results (APP-07).

    uv run python scripts/real_repos.py                    # every repo below
    uv run python scripts/real_repos.py --repo toolz -n 10
    uv run python scripts/real_repos.py --local path/to/project

For each project it clones a pinned revision, makes a virtualenv with pytest,
pydantic (the agent needs it) and the project installed, collects the tests,
then records a sample of them.
Each sample is checked against TraceCanvas's primary invariant: recording must not
change the test's outcome. It runs every test once without TraceCanvas and once
recorded, compares outcomes, and validates the trace against the contracts.

This clones and runs third-party code with your permissions. Only run it in a
development environment you are happy to run those projects' tests in.
"""

from __future__ import annotations

import argparse
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "python"))

from rho_tracecanvas_agent.contracts import InvocationRecord, read_trace  # noqa: E402
from rho_tracecanvas_agent.discovery import discover_tests  # noqa: E402
from rho_tracecanvas_agent.runner import run_pytest, run_test  # noqa: E402


@dataclass(frozen=True)
class Repo:
    name: str
    url: str
    ref: str  # tag or commit, so results are repeatable
    extras: tuple[str, ...] = ()
    pytest: str = "pytest"  # some suites only work with an older pytest


REPOS = [
    Repo("toolz", "https://github.com/pytoolz/toolz.git", "1.0.0"),
    Repo("more-itertools", "https://github.com/more-itertools/more-itertools.git", "v10.5.0"),
    # boltons' conftest uses the `path` hook argument that pytest 8 removed.
    Repo("boltons", "https://github.com/mahmoud/boltons.git", "24.1.0", pytest="pytest<8"),
    Repo("attrs", "https://github.com/python-attrs/attrs.git", "24.2.0", ("hypothesis",)),
]


@dataclass
class Sample:
    node_id: str
    plain: str
    recorded: str
    seconds_plain: float
    seconds_recorded: float
    invocations: int = 0
    trace_error: str | None = None

    @property
    def ok(self) -> bool:
        return self.trace_error is None and self.plain == self.recorded


@dataclass
class Report:
    name: str
    collected: int = 0
    collect_seconds: float = 0.0
    samples: list[Sample] = field(default_factory=list)
    error: str | None = None


def _sh(*args: str, cwd: Path | None = None) -> None:
    subprocess.run(args, cwd=cwd, check=True, capture_output=True, text=True)


def prepare(repo: Repo, workdir: Path, python_version: str) -> tuple[Path, str]:
    target = workdir / repo.name
    if not target.exists():
        _sh("git", "clone", "--quiet", "--depth", "1", "--branch", repo.ref, repo.url, str(target))
    venv = target / ".venv"
    if not venv.exists():
        _sh("uv", "venv", "--quiet", "-p", python_version, str(venv))
        _sh(
            "uv",
            "pip",
            "install",
            "--quiet",
            "-p",
            str(venv),
            repo.pytest,
            "pydantic>=2.7",  # imported by the agent inside the project's process
            "-e",
            ".",
            *repo.extras,
            cwd=target,
        )
    return target, str(venv / "bin" / "python")


def plain_outcome(project: Path, python: str, node_id: str, timeout: float) -> tuple[str, float]:
    """The test's outcome without TraceCanvas loaded at all."""
    result = run_pytest(
        project, ["-q", "-p", "no:rho-tracecanvas", "--", node_id], python=python, timeout=timeout
    )
    if result.timed_out:
        return "timeout", result.duration_s
    codes = {0: "passed", 1: "failed", 5: "not_run"}
    outcome = codes.get(result.exit_code or 0, "error")
    if outcome == "passed" and " skipped" in result.stdout and " passed" not in result.stdout:
        outcome = "skipped"
    return outcome, result.duration_s


def check(project: Path, python: str, node_id: str, out: Path, timeout: float) -> Sample:
    plain, plain_s = plain_outcome(project, python, node_id, timeout)
    result = run_test(project, node_id, out, python=python, timeout=timeout)
    recorded = "failed" if result.outcome == "error" and plain == "failed" else result.outcome
    sample = Sample(node_id, plain, recorded, plain_s, result.process.duration_s)
    if result.trace_path is None:
        if recorded == "passed":
            sample.trace_error = "no trace written"
        return sample
    try:
        _, records = read_trace(result.trace_path)
        sample.invocations = sum(isinstance(r, InvocationRecord) for r in records)
    except Exception as exc:  # report every failure mode, keep going
        sample.trace_error = f"{type(exc).__name__}: {exc}"
    return sample


def evenly(items: list, n: int) -> list:
    if len(items) <= n:
        return items
    step = len(items) / n
    return [items[int(i * step)] for i in range(n)]


def evaluate(name: str, project: Path, python: str, samples: int, timeout: float) -> Report:
    report = Report(name)
    started = time.monotonic()
    tests = discover_tests(project, python=python, timeout=timeout)
    report.collect_seconds = time.monotonic() - started
    report.collected = len(tests)
    with tempfile.TemporaryDirectory(prefix="rho-tracecanvas-real-") as tmp:
        for i, test in enumerate(evenly(tests, samples)):
            sample = check(project, python, test.node_id, Path(tmp) / str(i), timeout)
            report.samples.append(sample)
            mark = "ok " if sample.ok else "BAD"
            print(
                f"  {mark} {sample.plain:>8} → {sample.recorded:<8} "
                f"{sample.invocations:>6} calls  {test.node_id}",
                flush=True,
            )
    return report


def markdown(reports: list[Report]) -> str:
    lines = [
        "| Project | Tests collected | Collect (s) | Sampled | Same outcome | Valid traces "
        "| Median overhead |",
        "|---|---:|---:|---:|---:|---:|---:|",
    ]
    for r in reports:
        if r.error:
            lines.append(f"| {r.name} | error: {r.error} | | | | | |")
            continue
        same = sum(s.plain == s.recorded for s in r.samples)
        valid = sum(s.trace_error is None for s in r.samples)
        ratios = sorted(s.seconds_recorded / s.seconds_plain for s in r.samples if s.seconds_plain)
        median = f"{ratios[len(ratios) // 2]:.1f}x" if ratios else "n/a"
        lines.append(
            f"| {r.name} | {r.collected} | {r.collect_seconds:.1f} | {len(r.samples)} "
            f"| {same} | {valid} | {median} |"
        )
    mismatches = [(r.name, s) for r in reports for s in r.samples if not s.ok]
    if mismatches:
        lines += ["", "Mismatches:", ""]
        lines += [
            f"- {name} `{s.node_id}`: {s.plain} → {s.recorded}"
            f"{f' ({s.trace_error})' if s.trace_error else ''}"
            for name, s in mismatches
        ]
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--repo", action="append", help="Only these repos (by name).")
    parser.add_argument("--local", type=Path, action="append", help="Check a project on disk.")
    parser.add_argument("-n", "--samples", type=int, default=15, help="Tests to record per repo.")
    parser.add_argument(
        "--workdir", type=Path, default=Path(tempfile.gettempdir()) / "rho-tracecanvas-repos"
    )
    parser.add_argument("--python", default="3.12", help="Python version for repo virtualenvs.")
    parser.add_argument("--timeout", type=float, default=120.0)
    args = parser.parse_args()

    reports: list[Report] = []
    for path in args.local or []:
        print(f"{path}:")
        reports.append(evaluate(path.name, path, sys.executable, args.samples, args.timeout))
    if not args.local or args.repo:
        args.workdir.mkdir(parents=True, exist_ok=True)
        for repo in REPOS:
            if args.repo and repo.name not in args.repo:
                continue
            print(f"{repo.name} ({repo.ref}):")
            try:
                project, python = prepare(repo, args.workdir, args.python)
                reports.append(evaluate(repo.name, project, python, args.samples, args.timeout))
            except Exception as exc:
                reports.append(Report(repo.name, error=f"{type(exc).__name__}: {exc}"))
    print()
    print(markdown(reports))
    return 0 if all(not r.error and all(s.ok for s in r.samples) for r in reports) else 1


if __name__ == "__main__":
    raise SystemExit(main())
