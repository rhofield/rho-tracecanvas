"""Post-call argument snapshots reveal in-place mutation (plan 7.4)."""

from codeflow_agent.contracts import SnapshotRecord


def _snapshots(t):
    return {r.snapshot.id: r.snapshot for r in t.recorder.records if isinstance(r, SnapshotRecord)}


def _exit(t, inv):
    return next(e for e in t.events if e.invocation_id == inv.id and e.type in ("return", "unwind"))


def test_in_place_mutation_records_arguments_after_the_call(trace) -> None:
    t = trace(
        """
def mutate(items, label):
    items.append(99)
    label = "rebound"   # rebinding a parameter is not a mutation
    return None

def main():
    mutate([1, 2], "x")
"""
    )
    (inv,) = t.by_name("mutate")
    snaps = _snapshots(t)
    after = snaps[_exit(t, inv).metadata["argumentsAfterSnapshotId"]]
    assert snaps[inv.input_snapshot_id].representation == 'items=[1, 2], label="x"'
    assert after.representation == 'items=[1, 2, 99], label="x"'


def test_unchanged_arguments_record_nothing_extra(trace) -> None:
    t = trace(
        """
def pure(items):
    return sum(items)

def main():
    return pure([1, 2])
"""
    )
    (inv,) = t.by_name("pure")
    assert "argumentsAfterSnapshotId" not in _exit(t, inv).metadata


def test_mutation_before_an_exception_is_recorded_on_unwind(trace) -> None:
    t = trace(
        """
def fail(state):
    state["seen"] = True
    raise ValueError("boom")

def main():
    try:
        fail({})
    except ValueError:
        pass
"""
    )
    (inv,) = t.by_name("fail")
    event = _exit(t, inv)
    assert event.type == "unwind"
    after = _snapshots(t)[event.metadata["argumentsAfterSnapshotId"]]
    assert after.representation == 'state={"seen": True}'
