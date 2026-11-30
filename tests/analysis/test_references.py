import textwrap
from pathlib import Path

from codeflow_server.analysis.symbols import build_index


def _write(root: Path, rel: str, text: str) -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(textwrap.dedent(text))


def _pairs(index, symbol_id):  # type: ignore[no-untyped-def]
    return sorted((r.callee_id.split("::")[1], r.line) for r in index.callees_of(symbol_id))


def test_resolves_local_method_import_and_module_calls(tmp_path: Path) -> None:
    _write(tmp_path, "shop/__init__.py", "")
    _write(
        tmp_path,
        "shop/pricing.py",
        """\
        def tax(x):
            return x * 0.2


        class Cart:
            def __init__(self):
                self.items = []

            def total(self):
                return sum(self.items) + tax(sum(self.items))

            def describe(self):
                return f"{self.total()}"
        """,
    )
    _write(
        tmp_path,
        "shop/checkout.py",
        """\
        import shop.pricing as pricing
        from . import pricing as rel
        from .pricing import Cart, tax as levy


        def checkout():
            def fmt(v):
                return str(v)

            cart = Cart()
            levy(1)
            pricing.tax(2)
            rel.tax(3)
            cart.total()  # attribute of a value: not resolved
            print("done")  # builtin: not in the workspace
            return fmt(cart.describe())
        """,
    )

    index = build_index(tmp_path)

    assert _pairs(index, "py:shop/checkout.py::checkout") == [
        ("Cart", 10),
        ("checkout.<locals>.fmt@7", 16),
        ("tax", 11),
        ("tax", 12),
        ("tax", 13),
    ]
    assert _pairs(index, "py:shop/pricing.py::Cart.describe") == [("Cart.total", 13)]
    callers = {r.caller_id.split("::")[1] for r in index.callers_of("py:shop/pricing.py::tax")}
    assert callers == {"Cart.total", "checkout"}


def test_module_level_calls_belong_to_the_module(tmp_path: Path) -> None:
    _write(tmp_path, "main.py", "def run():\n    pass\n\n\nrun()\n")
    index = build_index(tmp_path)
    assert [r.caller_id for r in index.callers_of("py:main.py::run")] == ["py:main.py::<module>@1"]


def test_src_layout_imports_resolve(tmp_path: Path) -> None:
    _write(tmp_path, "src/lib/util.py", "def helper():\n    pass\n")
    _write(
        tmp_path,
        "tests/test_util.py",
        "from lib.util import helper\n\n\ndef test_it():\n    helper()\n",
    )
    index = build_index(tmp_path)
    assert [r.caller_id for r in index.callers_of("py:src/lib/util.py::helper")] == [
        "py:tests/test_util.py::test_it"
    ]
