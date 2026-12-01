import textwrap
from pathlib import Path

from rho_tracecanvas_server.analysis.references import find_imports
from rho_tracecanvas_server.analysis.symbols import build_index


def _write(root: Path, rel: str, text: str) -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(textwrap.dedent(text))


def _sources(root: Path) -> dict[str, str]:
    return {p.relative_to(root).as_posix(): p.read_text() for p in root.rglob("*.py")}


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
            cart.total()  # `cart = Cart()` gives the receiver a known class
            print("done")  # builtin: not in the workspace
            return fmt(cart.describe())
        """,
    )

    index = build_index(tmp_path)

    assert _pairs(index, "py:shop/checkout.py::checkout") == [
        ("Cart", 10),
        ("Cart.describe", 16),
        ("Cart.total", 14),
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


def test_package_under_a_non_src_root_resolves(tmp_path: Path) -> None:
    _write(tmp_path, "python/pkg/__init__.py", "")
    _write(tmp_path, "python/pkg/util.py", "def helper():\n    pass\n")
    _write(
        tmp_path, "python/pkg/app.py", "from pkg.util import helper\n\n\ndef run():\n    helper()\n"
    )
    _write(tmp_path, "tests/test_app.py", "import pkg.app\n\n\ndef test_it():\n    pkg.app.run()\n")
    index = build_index(tmp_path)
    assert [r.caller_id for r in index.callers_of("py:python/pkg/util.py::helper")] == [
        "py:python/pkg/app.py::run"
    ]
    imports = {(i.source_path, i.target_path) for i in find_imports(index, _sources(tmp_path))}
    assert ("python/pkg/app.py", "python/pkg/util.py") in imports
    assert ("tests/test_app.py", "python/pkg/app.py") in imports


def test_loose_modules_and_clashing_packages_do_not_resolve_by_root(tmp_path: Path) -> None:
    # A loose script named like the stdlib must not capture ``import json``.
    _write(tmp_path, "scripts/json.py", "")
    # Two packages named ``pkg`` under different roots: ambiguous, so neither wins.
    _write(tmp_path, "a/pkg/__init__.py", "")
    _write(tmp_path, "b/pkg/__init__.py", "")
    _write(tmp_path, "main.py", "import json\nimport pkg\n")
    index = build_index(tmp_path)
    assert find_imports(index, _sources(tmp_path)) == []


def test_resolves_inherited_super_typed_and_class_calls(tmp_path: Path) -> None:
    _write(
        tmp_path,
        "base.py",
        """\
        class Animal:
            def speak(self):
                return "..."

            def greet(self):
                return self.speak()
        """,
    )
    _write(
        tmp_path,
        "pets.py",
        """\
        from base import Animal


        class Dog(Animal):
            def speak(self):
                return super().speak() + "woof"

            def intro(self):
                return self.greet()


        def talk(pet: "Dog", other: Animal):
            pet.intro()
            other.speak()
            Dog.speak(pet)
            pet = make()  # rebound to an unknown value: no longer typed
            pet.intro()


        def make():
            return Dog()
        """,
    )

    index = build_index(tmp_path)

    # Inherited from Animal in another file.
    assert _pairs(index, "py:pets.py::Dog.intro") == [("Animal.greet", 9)]
    # super() starts at the base class.
    assert _pairs(index, "py:pets.py::Dog.speak") == [("Animal.speak", 6)]
    # A call through self resolves to the class's own definition, not overrides.
    assert _pairs(index, "py:base.py::Animal.greet") == [("Animal.speak", 6)]
    talk = sorted(
        (index.get(r.callee_id).file_path, r.callee_id.split("::")[1], r.line)
        for r in index.callees_of("py:pets.py::talk")
    )
    assert talk == [
        ("base.py", "Animal.speak", 14),
        ("pets.py", "Dog.intro", 13),
        ("pets.py", "Dog.speak", 15),
        ("pets.py", "make", 16),
    ]
