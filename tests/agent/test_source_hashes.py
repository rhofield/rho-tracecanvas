import hashlib
from pathlib import Path

import pytest

from rho_tracecanvas_agent import recording
from rho_tracecanvas_agent.contracts import SourceRecord, read_trace
from rho_tracecanvas_agent.runner import run_test

SOURCE = "def add(a, b):\n    return a + b\n"


def _run(tmp_path: Path):  # type: ignore[no-untyped-def]
    (tmp_path / "calc.py").write_text(SOURCE)
    (tmp_path / "unused.py").write_text("x = 1\n")
    (tmp_path / "test_calc.py").write_text(
        "from calc import add\n\n\ndef test_add():\n    assert add(1, 2) == 3\n"
    )
    result = run_test(tmp_path, "test_calc.py::test_add", tmp_path / "out")
    header, records = read_trace(result.trace_path)
    return header, list(records)


def test_trace_records_hashes_and_text_of_recorded_source_files(tmp_path: Path) -> None:
    header, records = _run(tmp_path)

    sources = header.run.metadata["sources"]
    assert sources["calc.py"] == hashlib.sha256(SOURCE.encode()).hexdigest()
    assert "test_calc.py" in sources
    assert "unused.py" not in sources
    embedded = {r.path: r for r in records if isinstance(r, SourceRecord)}
    assert embedded["calc.py"].content == SOURCE
    assert embedded["calc.py"].sha256 == sources["calc.py"]
    assert set(embedded) == set(sources)


def test_source_text_over_the_cap_keeps_only_its_hash(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(recording, "MAX_SOURCE_FILE_BYTES", 10)
    (tmp_path / "calc.py").write_text(SOURCE)
    (record,) = recording.source_records({"calc.py": str(tmp_path / "calc.py")})
    assert record.content is None
    assert record.sha256 == hashlib.sha256(SOURCE.encode()).hexdigest()
