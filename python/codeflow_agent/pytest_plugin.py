"""pytest plugin loaded into the target project's test process.

It talks to the Codeflow side through files rather than terminal output, so
nothing depends on parsing pytest's human-readable report.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

COLLECT_FORMAT_VERSION = 1


def pytest_addoption(parser: pytest.Parser) -> None:
    group = parser.getgroup("codeflow")
    group.addoption(
        "--codeflow-collect-output",
        metavar="PATH",
        default=None,
        help="Write collected test items as JSON to PATH (used with --collect-only).",
    )


def pytest_collection_finish(session: pytest.Session) -> None:
    target = session.config.getoption("codeflow_collect_output")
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
