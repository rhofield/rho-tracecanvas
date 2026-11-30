import textwrap

from rho_tracecanvas_server.analysis.branches import index_branches

SOURCE = textwrap.dedent(
    """\
    def classify(n):
        if n < 0:
            return "negative"
        elif n == 0:
            return "zero"
        else:
            if n > 100:
                return "huge"
        return "positive"


    def parse(text):
        try:
            value = int(text)
        except ValueError:
            return None
        else:
            return value
        finally:
            pass


    def route(cmd):
        match cmd:
            case "go":
                return 1
            case _:
                return 2


    def search(items):
        for item in items:
            if item:
                break
        else:
            return None

        def inner():
            if True:
                pass
        return inner
    """
)


def _summary(points):  # type: ignore[no-untyped-def]
    return [
        (
            p.symbol_id.split("::")[1],
            p.kind,
            p.line,
            [(a.label, a.start_line, a.end_line) for a in p.arms],
        )
        for p in points
    ]


def test_indexes_branch_points_and_arm_spans() -> None:
    assert _summary(index_branches("m.py", SOURCE)) == [
        (
            "classify",
            "if",
            2,
            [
                ("if n < 0", 3, 3),
                ("elif n == 0", 5, 5),
                ("else", 7, 8),
            ],
        ),
        ("classify", "if", 7, [("if n > 100", 8, 8), ("(no else)", None, None)]),
        (
            "parse",
            "try",
            13,
            [
                ("try", 14, 14),
                ("except ValueError", 16, 16),
                ("else", 18, 18),
                ("finally", 20, 20),
            ],
        ),
        ("route", "match", 24, [("case 'go'", 26, 26), ("case _", 28, 28)]),
        ("search", "for", 32, [("for", 33, 34), ("else", 36, 36)]),
        ("search", "if", 33, [("if item", 34, 34), ("(no else)", None, None)]),
        ("search.<locals>.inner@38", "if", 39, [("if True", 40, 40), ("(no else)", None, None)]),
    ]


def test_branch_ids_are_stable_per_symbol_and_line() -> None:
    first = index_branches("m.py", SOURCE)[0]
    assert first.id == "py:m.py::classify#L2"
