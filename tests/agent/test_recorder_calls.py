import sys

from rho_tracecanvas_agent.tracing.recorder import Recorder
from rho_tracecanvas_agent.tracing.source_filter import SourceFilter

NESTED = """
def leaf(x):
    return x + 1

def middle(x):
    return leaf(x) + leaf(x)

def main():
    return middle(1)
"""


def test_records_calls_with_parents(trace) -> None:
    t = trace(NESTED)
    assert t.result == 4
    assert t.names() == ["main", "middle", "leaf", "leaf"]
    (main,) = t.by_name("main")
    (middle,) = t.by_name("middle")
    assert main.parent_invocation_id is None
    assert middle.parent_invocation_id == main.id
    assert [i.parent_invocation_id for i in t.by_name("leaf")] == [middle.id, middle.id]
    assert all(i.status == "returned" for i in t.invocations)
    assert all(int(i.end_time_ns) >= int(i.start_time_ns) for i in t.invocations)


def test_events_are_ordered_and_paired(trace) -> None:
    t = trace(NESTED)
    assert [e.sequence for e in t.events] == list(range(1, len(t.events) + 1))
    types = [(e.type, t.symbols[e.symbol_id].name) for e in t.events]
    assert types == [
        ("call", "main"),
        ("call", "middle"),
        ("call", "leaf"),
        ("return", "leaf"),
        ("call", "leaf"),
        ("return", "leaf"),
        ("return", "middle"),
        ("return", "main"),
    ]


def test_symbols_are_written_once_before_use(trace) -> None:
    t = trace(NESTED)
    seen: set[str] = set()
    for record in t.recorder.records:
        if record.kind == "symbol":
            assert record.symbol.id not in seen
            seen.add(record.symbol.id)
        elif record.kind == "event":
            assert record.event.symbol_id in seen
    leaf = next(s for s in t.symbols.values() if s.name == "leaf")
    assert leaf.kind == "function"
    assert leaf.start_line == 2 and leaf.end_line == 3
    assert leaf.id.endswith(".py::leaf")


def test_calls_through_excluded_code_keep_project_parent(trace) -> None:
    t = trace("def key(x):\n    return -x\n\ndef main():\n    return sorted([1, 2, 3], key=key)\n")
    (main,) = t.by_name("main")
    keys = t.by_name("key")
    assert len(keys) == 3
    assert {k.parent_invocation_id for k in keys} == {main.id}


def test_methods_lambdas_and_recursion(trace) -> None:
    t = trace(
        """
class Counter:
    def bump(self, n):
        return n if n == 0 else self.bump(n - 1)

def main():
    f = lambda: Counter().bump(2)
    return f()
"""
    )
    assert t.names() == [
        "main",
        "main.<locals>.<lambda>",
        "Counter.bump",
        "Counter.bump",
        "Counter.bump",
    ]
    bumps = t.by_name("Counter.bump")
    assert bumps[1].parent_invocation_id == bumps[0].id
    assert bumps[2].parent_invocation_id == bumps[1].id
    kinds = {s.qualified_name: s.kind for s in t.symbols.values()}
    assert kinds["Counter.bump"] == "method"
    assert kinds["main.<locals>.<lambda>"] == "function"


def test_generators_are_marked_unsupported(trace) -> None:
    t = trace("def gen():\n    yield 1\n    yield 2\n\ndef main():\n    return list(gen())\n")
    assert t.result == [1, 2]
    (gen,) = t.by_name("gen")
    assert gen.status == "incomplete"
    call = next(e for e in t.events if e.invocation_id == gen.id)
    assert call.metadata == {"unsupported": "generator"}


def test_restores_previous_tracer(tmp_path) -> None:
    before = sys.gettrace()
    recorder = Recorder("r", SourceFilter(tmp_path))
    with recorder:
        assert sys.gettrace() is not before
    assert sys.gettrace() is before
