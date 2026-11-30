from pathlib import Path

import pytest

from rho_tracecanvas_agent.discovery import DiscoveryError, discover_tests

EXAMPLE = Path(__file__).resolve().parents[2] / "examples" / "basic_project"


def test_discovers_example_tests() -> None:
    tests = discover_tests(EXAMPLE)
    assert len(tests) == 8
    first = tests[0]
    assert first.node_id.startswith("tests/test_checkout.py::")
    assert first.file_path == "tests/test_checkout.py"
    assert first.line is not None and first.line > 1
    assert len({t.node_id for t in tests}) == 8


def test_parametrized_ids_are_preserved(tmp_path: Path) -> None:
    (tmp_path / "test_p.py").write_text(
        "import pytest\n\n@pytest.mark.parametrize('x', [1, 2])\ndef test_x(x):\n    pass\n"
    )
    ids = [t.node_id for t in discover_tests(tmp_path)]
    assert ids == ["test_p.py::test_x[1]", "test_p.py::test_x[2]"]


def test_empty_project_returns_no_tests(tmp_path: Path) -> None:
    assert discover_tests(tmp_path) == []


def test_collection_error_raises(tmp_path: Path) -> None:
    (tmp_path / "test_broken.py").write_text("import does_not_exist\n")
    with pytest.raises(DiscoveryError) as info:
        discover_tests(tmp_path)
    assert "does_not_exist" in info.value.output
