import pytest

from rho_tracecanvas_agent.contracts import SnapshotRecord

SOURCE = """
class InvalidOrder(ValueError):
    pass

def validate(n):
    if n < 0:
        raise InvalidOrder(f"negative: {n}")
    return n

def middle(n):
    return validate(n) * 2

def safe(n):
    try:
        return middle(n)
    except InvalidOrder:
        return 0

def main(n):
    return middle(n)
"""


def _snaps(t):
    return {r.snapshot.id: r.snapshot for r in t.recorder.records if isinstance(r, SnapshotRecord)}


def _events(t, inv, type_=None):
    return [e for e in t.events if e.invocation_id == inv.id and (type_ is None or e.type == type_)]


def test_escaping_exception_unwinds_every_frame(trace) -> None:
    t = trace(SOURCE, "main", -1)
    assert type(t.error).__name__ == "InvalidOrder"
    assert [i.status for i in t.in_call_order()] == ["raised", "raised", "raised"]
    snaps = _snaps(t)
    ids = {i.exception_snapshot_id for i in t.invocations}
    assert len(ids) == 1  # one exception, snapshotted once
    exc = snaps[ids.pop()]
    assert exc.value["kind"] == "exception"
    assert exc.value["message"] == "negative: -1"
    assert exc.representation == 'InvalidOrder("negative: -1")'
    assert exc.value["location"]["function"] == "validate"
    assert exc.value["location"]["line"] == 7
    for inv in t.invocations:
        assert inv.output_snapshot_id is None
        assert [e.type for e in _events(t, inv)] == ["call", "exception", "unwind"]
    (validate,) = t.by_name("validate")
    (middle,) = t.by_name("middle")
    assert _events(t, validate, "exception")[0].metadata["raisedHere"] is True
    assert _events(t, middle, "exception")[0].metadata["raisedHere"] is False


def test_handled_exception_is_not_an_unwind(trace) -> None:
    t = trace(SOURCE, "safe", -1)
    assert t.error is None and t.result == 0
    (safe,) = t.by_name("safe")
    assert safe.status == "returned"
    assert _snaps(t)[safe.output_snapshot_id].representation == "0"
    (exc_event,) = _events(t, safe, "exception")
    assert exc_event.metadata == {"raisedHere": False}
    assert [e.type for e in _events(t, safe)] == ["call", "exception", "return"]
    assert {i.status for i in t.by_name("middle") + t.by_name("validate")} == {"raised"}


def test_exception_events_are_in_sequence_order(trace) -> None:
    t = trace(SOURCE, "safe", -1)
    assert [e.sequence for e in t.events] == sorted(e.sequence for e in t.events)
    types = [(e.type, t.symbols[e.symbol_id].name) for e in t.events]
    assert types == [
        ("call", "safe"),
        ("call", "middle"),
        ("call", "validate"),
        ("exception", "validate"),
        ("unwind", "validate"),
        ("exception", "middle"),
        ("unwind", "middle"),
        ("exception", "safe"),
        ("return", "safe"),
    ]


@pytest.mark.parametrize(
    "body",
    [
        # handler calls another project function
        "def log(e):\n    return str(e)\n\ndef main():\n    try:\n        {}['k']\n"
        "    except KeyError as e:\n        return log(e)\n",
        # finally re-raises after cleanup
        "def main():\n    try:\n        raise ValueError('x')\n    finally:\n        y = 1\n",
    ],
)
def test_handler_and_finally_paths(trace, body: str) -> None:
    t = trace(body)
    (main,) = t.by_name("main")
    if t.error is None:
        assert main.status == "returned"
        assert t.by_name("log")[0].status == "returned"
    else:
        assert main.status == "raised"
        assert _events(t, main)[-1].type == "unwind"


def test_none_return_without_exception_is_a_return(trace) -> None:
    t = trace("def main():\n    return None\n")
    assert t.invocations[0].status == "returned"


def test_custom_str_is_not_called(trace) -> None:
    t = trace(
        "class E(Exception):\n    def __str__(self):\n        raise AssertionError\n\n"
        "def main():\n    raise E('x')\n"
    )
    (main,) = t.by_name("main")
    snap = _snaps(t)[main.exception_snapshot_id]
    assert snap.value["message"] is None
    assert snap.value["args"]["items"][0]["value"] == "x"


def test_chained_cause_is_recorded(trace) -> None:
    t = trace(
        "def main():\n    try:\n        {}['sku']\n    except KeyError as e:\n"
        "        raise ValueError('bad') from e\n"
    )
    (main,) = t.by_name("main")
    snap = _snaps(t)[main.exception_snapshot_id]
    assert snap.value["cause"] == {"type": "KeyError", "message": "'sku'"}


def test_recorder_failure_does_not_break_the_traced_code(trace, monkeypatch) -> None:
    from rho_tracecanvas_agent.serialization import Snapshotter

    def broken(self, value):
        raise RuntimeError("serializer bug")

    monkeypatch.setattr(Snapshotter, "value", broken)
    t = trace("def f():\n    return 1\n\ndef main():\n    return f() + 1\n")
    assert t.result == 2 and t.error is None
    assert t.recorder.failure == "RuntimeError: serializer bug"
    assert {i.status for i in t.invocations} == {"incomplete"}
