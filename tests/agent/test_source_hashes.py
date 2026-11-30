import hashlib
from pathlib import Path

from codeflow_agent.contracts import read_trace
from codeflow_agent.runner import run_test

SOURCE = "def add(a, b):\n    return a + b\n"


def test_trace_records_hashes_of_recorded_source_files(tmp_path: Path) -> None:
    (tmp_path / "calc.py").write_text(SOURCE)
    (tmp_path / "unused.py").write_text("x = 1\n")
    (tmp_path / "test_calc.py").write_text(
        "from calc import add\n\n\ndef test_add():\n    assert add(1, 2) == 3\n"
    )

    result = run_test(tmp_path, "test_calc.py::test_add", tmp_path / "out")
    header, _ = read_trace(result.trace_path)

    sources = header.run.metadata["sources"]
    assert sources["calc.py"] == hashlib.sha256(SOURCE.encode()).hexdigest()
    assert "test_calc.py" in sources
    assert "unused.py" not in sources
