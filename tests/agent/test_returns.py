from rho_tracecanvas_agent.contracts import SnapshotRecord


def _snapshots(t):
    return {r.snapshot.id: r.snapshot for r in t.recorder.records if isinstance(r, SnapshotRecord)}


def test_return_values_are_snapshotted(trace) -> None:
    t = trace(
        """
from dataclasses import dataclass

@dataclass
class Total:
    amount: int

def nothing():
    pass

def build(n):
    return Total(n * 2)

def main():
    nothing()
    return [build(1), build(2)]
"""
    )
    snaps = _snapshots(t)
    (nothing,) = t.by_name("nothing")
    assert snaps[nothing.output_snapshot_id].representation == "None"
    assert [snaps[b.output_snapshot_id].representation for b in t.by_name("build")] == [
        "Total(amount=2)",
        "Total(amount=4)",
    ]
    (main,) = t.by_name("main")
    assert snaps[main.output_snapshot_id].representation == "[Total(amount=2), Total(amount=4)]"
    for inv in t.invocations:
        ret = next(e for e in t.events if e.invocation_id == inv.id and e.type == "return")
        assert ret.snapshot_id == inv.output_snapshot_id


def test_returned_object_mutated_later_keeps_snapshot(trace) -> None:
    t = trace(
        """
def make():
    return {"n": 1}

def main():
    d = make()
    d["n"] = 2
    return d
"""
    )
    (make,) = t.by_name("make")
    assert _snapshots(t)[make.output_snapshot_id].representation == '{"n": 1}'


def test_snapshots_precede_references(trace) -> None:
    t = trace("def f(x):\n    return x\n\ndef main():\n    return f(1)\n")
    seen = set()
    for r in t.recorder.records:
        if r.kind == "snapshot":
            seen.add(r.snapshot.id)
        elif r.kind == "event" and r.event.snapshot_id:
            assert r.event.snapshot_id in seen
