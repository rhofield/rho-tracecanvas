import ast
import textwrap

import pytest

from rho_tracecanvas_server.analysis.signatures import signature
from rho_tracecanvas_server.analysis.symbols import index_source


def _sig(source: str) -> str | None:
    return signature(ast.parse(textwrap.dedent(source)).body[0])


@pytest.mark.parametrize(
    ("source", "expected"),
    [
        ("def f(): pass", "def f()"),
        (
            "def f(a, b=1, *args, c, d: int = 2, **kw) -> str: pass",
            "def f(a, b=1, *args, c, d: int = 2, **kw) -> str",
        ),
        ("def f(a, /, b, *, c=None): pass", "def f(a, /, b, *, c=None)"),
        ("async def f(x: list[int]) -> None: pass", "async def f(x: list[int]) -> None"),
        ("def f(x=" + repr("y" * 60) + "): pass", "def f(x=…)"),
        ("class A: pass", "class A"),
        ("class A(Base, metaclass=Meta): pass", "class A(Base, metaclass=Meta)"),
        ("f = lambda x, y=2: x", None),
    ],
)
def test_signature_rendering(source: str, expected: str | None) -> None:
    assert _sig(source) == expected


def test_lambda_signature() -> None:
    lam = ast.parse("f = lambda x, y=2: x").body[0].value  # type: ignore[attr-defined]
    assert signature(lam) == "lambda x, y=2"


def test_symbols_carry_signatures_and_cleaned_docstrings() -> None:
    source = textwrap.dedent(
        '''\
        """Module docs."""


        class Greeter:
            """Says hello.

                Indented detail.
            """

            def greet(self, name: str) -> str:
                """Return a greeting."""
                return f"hi {name}"

            def bare(self):
                return 1
        '''
    )
    symbols = {s.qualified_name: s for s in index_source("g.py", source)}

    assert symbols["<module>"].docstring == "Module docs."
    assert symbols["<module>"].signature is None
    assert symbols["Greeter"].docstring == "Says hello.\n\nIndented detail."
    assert symbols["Greeter"].signature == "class Greeter"
    assert symbols["Greeter.greet"].signature == "def greet(self, name: str) -> str"
    assert symbols["Greeter.greet"].docstring == "Return a greeting."
    assert symbols["Greeter.bare"].docstring is None
