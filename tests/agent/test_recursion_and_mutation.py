"""TRACE-10: recursion, repeated calls and mutable objects."""

import itertools
import sys

from rho_tracecanvas_agent.contracts import SnapshotRecord


def _snaps(t):
    return {r.snapshot.id: r.snapshot for r in t.recorder.records if isinstance(r, SnapshotRecord)}


def _inputs(t, inv):
    return _snaps(t)[inv.input_snapshot_id].representation


def _output(t, inv):
    return _snaps(t)[inv.output_snapshot_id].representation


# -- recursion ---------------------------------------------------------------

FACTORIAL = """
def fact(n):
    return 1 if n <= 1 else n * fact(n - 1)

def main(n):
    return fact(n)
"""


def test_direct_recursion_builds_a_parent_chain(trace) -> None:
    t = trace(FACTORIAL, "main", 30)
    facts = t.by_name("fact")
    assert len(facts) == 30
    (main,) = t.by_name("main")
    parents = [main.id] + [f.id for f in facts[:-1]]
    assert [f.parent_invocation_id for f in facts] == parents
    assert [_inputs(t, f) for f in facts] == [f"n={n}" for n in range(30, 0, -1)]
    assert _output(t, facts[-1]) == "1"
    assert _output(t, facts[0]) == str(t.result)
    assert len({f.symbol_id for f in facts}) == 1
    assert sum(1 for s in t.symbols.values() if s.name == "fact") == 1


def test_mutual_recursion(trace) -> None:
    t = trace(
        """
def is_even(n):
    return True if n == 0 else is_odd(n - 1)

def is_odd(n):
    return False if n == 0 else is_even(n - 1)

def main():
    return is_even(5)
"""
    )
    assert t.result is False
    assert t.names()[1:] == ["is_even", "is_odd"] * 3
    chain = t.in_call_order()
    for parent, child in itertools.pairwise(chain):
        assert child.parent_invocation_id == parent.id


def test_exception_unwinds_every_recursive_level(trace) -> None:
    t = trace(
        """
def descend(n):
    if n == 0:
        raise LookupError("bottom")
    return descend(n - 1)

def main():
    try:
        descend(10)
    except LookupError:
        return "caught"
"""
    )
    assert t.result == "caught"
    levels = t.by_name("descend")
    assert len(levels) == 11
    assert {i.status for i in levels} == {"raised"}
    assert len({i.exception_snapshot_id for i in levels}) == 1
    unwinds = [e for e in t.events if e.type == "unwind"]
    # Innermost unwinds first.
    assert [e.invocation_id for e in unwinds] == [i.id for i in reversed(levels)]
    assert t.by_name("main")[0].status == "returned"


def test_recursion_error_is_recorded_or_flagged(trace) -> None:
    limit = sys.getrecursionlimit()
    sys.setrecursionlimit(200)
    try:
        t = trace(
            """
def forever(n):
    return forever(n + 1)

def main():
    try:
        forever(0)
    except RecursionError:
        return "overflow"
"""
        )
    finally:
        sys.setrecursionlimit(limit)
    assert t.result == "overflow"  # the traced program's behaviour is preserved
    levels = t.by_name("forever")
    assert levels
    if t.recorder.failure is None:
        assert {i.status for i in levels} == {"raised"}
    else:  # the recorder itself ran out of stack: flagged, never silently wrong
        assert "RecursionError" in t.recorder.failure
        assert {i.status for i in levels} <= {"raised", "incomplete"}


# -- repeated calls ----------------------------------------------------------


def test_repeated_calls_get_distinct_invocations_and_snapshots(trace) -> None:
    t = trace(
        """
def square(x):
    return x * x

def main():
    return [square(i) for i in range(100)]
"""
    )
    calls = t.by_name("square")
    assert len(calls) == 100
    assert len({c.id for c in calls}) == 100
    assert len({c.symbol_id for c in calls}) == 1
    assert len({c.input_snapshot_id for c in calls}) == 100
    assert [_inputs(t, c) for c in calls[:3]] == ["x=0", "x=1", "x=2"]
    assert [_output(t, c) for c in calls[-2:]] == ["9604", "9801"]
    assert [e.sequence for e in t.events] == list(range(1, len(t.events) + 1))


def test_repeated_calls_from_different_parents(trace) -> None:
    t = trace(
        """
def leaf():
    return 1

def a():
    return leaf()

def b():
    return leaf() + leaf()

def main():
    return a() + b()
"""
    )
    (a,), (b,) = t.by_name("a"), t.by_name("b")
    assert [x.parent_invocation_id for x in t.by_name("leaf")] == [a.id, b.id, b.id]


# -- mutable objects ---------------------------------------------------------


def test_in_place_mutation_does_not_change_pre_call_snapshot(trace) -> None:
    t = trace(
        """
def add_item(cart, item):
    cart["items"].append(item)
    cart["count"] += 1

def main():
    cart = {"items": [], "count": 0}
    add_item(cart, "book")
    add_item(cart, "pen")
    return cart
"""
    )
    first, second = t.by_name("add_item")
    assert _inputs(t, first) == 'cart={"items": [], "count": 0}, item="book"'
    assert _inputs(t, second) == 'cart={"items": ["book"], "count": 1}, item="pen"'
    assert _output(t, first) == "None"
    (main,) = t.by_name("main")
    assert _output(t, main) == '{"items": ["book", "pen"], "count": 2}'


def test_mutating_self_and_shared_references(trace) -> None:
    t = trace(
        """
from dataclasses import dataclass, field

@dataclass
class Account:
    balance: int = 0
    history: list = field(default_factory=list)

    def deposit(self, amount):
        self.balance += amount
        self.history.append(amount)
        return self.balance

def main():
    acct = Account()
    shared = [acct, acct]
    acct.deposit(5)
    acct.deposit(7)
    return shared
"""
    )
    first, second = t.by_name("Account.deposit")
    assert _inputs(t, first) == "self=Account(balance=0, history=[]), amount=5"
    assert _inputs(t, second) == "self=Account(balance=5, history=[5]), amount=7"
    assert _output(t, second) == "12"
    (main,) = t.by_name("main")
    # The same object twice is shared, not a cycle.
    assert (
        _output(t, main)
        == "[Account(balance=12, history=[5, 7]), Account(balance=12, history=[5, 7])]"
    )


def test_self_referencing_structure_mutated_during_call(trace) -> None:
    t = trace(
        """
def link(node):
    node["next"] = node
    return node

def main():
    return link({"v": 1})
"""
    )
    (link,) = t.by_name("link")
    assert _inputs(t, link) == 'node={"v": 1}'
    out = _snaps(t)[link.output_snapshot_id].value
    assert out["entries"][1]["value"]["kind"] == "cycle"
