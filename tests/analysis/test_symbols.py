import sys
import textwrap
from pathlib import Path

from rho_tracecanvas_agent.tracing.source_filter import SourceFilter
from rho_tracecanvas_server.analysis.symbols import build_index, index_source, symbol_id

SOURCE = textwrap.dedent(
    """\
    import functools


    def top(a, b=1):
        def inner():
            return a
        return inner()


    class Shape:
        sides = 0

        def __init__(self, name):
            self.name = name

        @staticmethod
        def make():
            return Shape("x")

        @functools.cache
        def area(self):
            return 0

        class Meta:
            pass


    async def fetch():
        pass


    square = lambda x: x * x
    """
)


def test_indexes_definitions_with_qualified_names_and_kinds() -> None:
    symbols = {s.qualified_name: s for s in index_source("pkg/shapes.py", SOURCE)}

    assert {q: s.kind for q, s in symbols.items()} == {
        "<module>": "module",
        "top": "function",
        "top.<locals>.inner": "function",
        "Shape": "class",
        "Shape.__init__": "method",
        "Shape.make": "function",
        "Shape.area": "method",
        "Shape.Meta": "class",
        "fetch": "function",
        "<lambda>": "function",
    }
    assert symbols["top"].id == "py:pkg/shapes.py::top"
    assert symbols["<lambda>"].id == "py:pkg/shapes.py::<lambda>@32"
    assert (symbols["top"].start_line, symbols["top"].end_line) == (4, 7)
    # A decorated definition starts at its decorator, like code.co_firstlineno.
    assert symbols["Shape.area"].start_line == 20
    assert symbols["top.<locals>.inner"].parent_symbol_id == symbols["top"].id
    assert symbols["Shape.__init__"].parent_symbol_id == symbols["Shape"].id
    assert symbols["top"].parent_symbol_id == symbols["<module>"].id


def test_ids_match_the_recorder_for_real_code_objects(tmp_path: Path) -> None:
    module_path = tmp_path / "shapes.py"
    module_path.write_text(SOURCE)
    namespace: dict[str, object] = {}
    exec(compile(SOURCE, str(module_path), "exec"), namespace)
    shape = namespace["Shape"]
    codes = [
        namespace["top"].__code__,  # type: ignore[attr-defined]
        shape.__init__.__code__,  # type: ignore[attr-defined]
        shape.area.__wrapped__.__code__,  # type: ignore[attr-defined]
        namespace["square"].__code__,  # type: ignore[attr-defined]
    ]
    source_filter = SourceFilter(tmp_path)
    static_ids = {s.id for s in index_source("shapes.py", SOURCE)}

    for code in codes:
        path = source_filter.relative_path(code.co_filename)
        assert symbol_id(path, code.co_qualname, code.co_firstlineno) in static_ids


def test_innermost_symbol_at_line(tmp_path: Path) -> None:
    (tmp_path / "shapes.py").write_text(SOURCE)
    index = build_index(tmp_path)

    assert index.innermost_at("shapes.py", 6).qualified_name == "top.<locals>.inner"
    assert index.innermost_at("shapes.py", 7).qualified_name == "top"
    assert index.innermost_at("shapes.py", 1) is None
    assert index.innermost_at("missing.py", 1) is None


def test_build_index_reports_unparsable_files(tmp_path: Path) -> None:
    (tmp_path / "good.py").write_text("def ok():\n    pass\n")
    (tmp_path / "bad.py").write_text("def broken(:\n")

    index = build_index(tmp_path)

    assert list(index.files) == ["good.py"]
    assert index.get("py:good.py::ok") is not None
    assert [(f.path, f.line) for f in index.failures] == [("bad.py", 1)]


def test_does_not_execute_project_code(tmp_path: Path) -> None:
    (tmp_path / "boom.py").write_text("import sys\nsys.exit('executed')\n")
    build_index(tmp_path)
    assert "boom" not in sys.modules
