import json
import sysconfig
from pathlib import Path

import pytest

import rho_tracecanvas_agent
from rho_tracecanvas_agent.tracing.source_filter import SourceFilter


@pytest.fixture
def project(tmp_path: Path) -> Path:
    for rel in [
        "pkg/mod.py",
        "tests/test_mod.py",
        ".venv/lib/python3.11/site-packages/dep/x.py",
        "venv/lib/y.py",
        "pkg/__pycache__/mod.py",
        "notes.txt",
    ]:
        (tmp_path / rel).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / rel).write_text("")
    return tmp_path


@pytest.mark.parametrize("rel", ["pkg/mod.py", "tests/test_mod.py"])
def test_includes_project_sources(project: Path, rel: str) -> None:
    assert SourceFilter(project).includes(str(project / rel))


@pytest.mark.parametrize(
    "rel",
    [
        ".venv/lib/python3.11/site-packages/dep/x.py",
        "venv/lib/y.py",
        "pkg/__pycache__/mod.py",
        "notes.txt",
    ],
)
def test_excludes_environments_and_non_sources(project: Path, rel: str) -> None:
    assert not SourceFilter(project).includes(str(project / rel))


@pytest.mark.parametrize("name", ["<string>", "<frozen importlib._bootstrap>", ""])
def test_excludes_synthetic_files(project: Path, name: str) -> None:
    assert not SourceFilter(project).includes(name)


def test_excludes_stdlib_and_installed_packages(project: Path) -> None:
    f = SourceFilter(project)
    assert not f.includes(json.__file__)
    assert not f.includes(pytest.__file__)
    assert not f.includes(str(Path(sysconfig.get_paths()["stdlib"]) / "os.py"))


def test_excludes_rho_tracecanvas_itself_even_inside_root() -> None:
    root = Path(rho_tracecanvas_agent.__file__).resolve().parents[2]
    f = SourceFilter(root)
    assert not f.includes(rho_tracecanvas_agent.__file__)
    assert f.includes(str(root / "examples/basic_project/orders/checkout.py"))


def test_outside_roots_and_extra_roots(project: Path, tmp_path_factory) -> None:
    other = tmp_path_factory.mktemp("lib")
    (other / "lib.py").write_text("")
    assert not SourceFilter(project).includes(str(other / "lib.py"))
    f = SourceFilter(project, extra_roots=[other])
    assert f.includes(str(other / "lib.py"))
    assert f.relative_path(str(other / "lib.py")) == "lib.py"


def test_custom_exclusions(project: Path) -> None:
    f = SourceFilter(project, excluded_paths=[project / "tests"])
    assert not f.includes(str(project / "tests/test_mod.py"))
    assert f.relative_path(str(project / "pkg/mod.py")) == "pkg/mod.py"
