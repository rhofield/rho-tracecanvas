import dataclasses
import enum
from decimal import Decimal

from rho_tracecanvas_agent.contracts import SnapshotRecord
from rho_tracecanvas_agent.serialization import SnapshotLimits, Snapshotter


def snap(value, **limits):
    return Snapshotter(SnapshotLimits(**limits)).value(value)


@dataclasses.dataclass
class Point:
    x: int
    y: int


class Color(enum.Enum):
    RED = 1


class Loud:
    def __repr__(self):  # must never be called
        raise AssertionError("repr called")

    @property
    def boom(self):
        raise AssertionError("property evaluated")


def test_primitives_and_containers() -> None:
    s = snap({"a": [1, 2.5, None, True], "b": (Decimal("1.10"),), "c": {3, 1}})
    assert s.encoding == "json" and not s.truncated and not s.redacted
    assert s.representation == '{"a": [1, 2.5, None, True], "b": (1.10,), "c": {1, 3}}'
    assert s.value["entries"][0]["value"]["items"][0] == {"type": "int", "value": 1}


def test_dataclass_enum_and_arbitrary_objects() -> None:
    assert snap(Point(1, 2)).representation == "Point(x=1, y=2)"
    assert snap(Color.RED).representation == "Color.RED"
    s = snap(Loud())
    assert s.value["kind"] == "object" and s.representation == "<Loud object>"


def test_limits_truncate() -> None:
    s = snap(list(range(10)), max_items=3)
    assert s.truncated and s.value["length"] == 10 and len(s.value["items"]) == 3
    s = snap("x" * 50, max_string=10)
    assert s.truncated and s.value["value"] == "x" * 10 and s.value["length"] == 50
    s = snap([[[[1]]]], max_depth=2)
    assert s.truncated and s.value["items"][0]["items"][0]["kind"] == "depth_limit"
    s = snap(list(range(1000)), max_items=1000, max_snapshot_bytes=200)
    assert s.truncated and s.value["kind"] == "size_limit"


def test_cycles_are_detected() -> None:
    a: list = [1]
    a.append(a)
    assert snap(a).value["items"][1]["kind"] == "cycle"
    shared = [1]
    assert "cycle" not in str(snap([shared, shared]).value)  # shared is not a cycle


def test_sensitive_keys_are_redacted() -> None:
    s = snap({"user": "ada", "password": "hunter2", "API_KEY": "k"})
    assert s.redacted
    assert "hunter2" not in s.model_dump_json() and '"k"' not in s.representation
    s = Snapshotter().arguments({"token": "abc", "n": 1})
    assert s.redacted and s.representation == "token=<redacted>, n=1"


def test_arguments_are_snapshotted_at_call_time(trace) -> None:
    t = trace(
        """
def mutate(items, *rest, scale=2, **extra):
    items.append(99)
    return None

def main():
    data = [1, 2]
    mutate(data, 3, scale=5, flag=True)
    return data
"""
    )
    assert t.result == [1, 2, 99]
    (inv,) = t.by_name("mutate")
    snapshots = {
        r.snapshot.id: r.snapshot for r in t.recorder.records if isinstance(r, SnapshotRecord)
    }
    inputs = snapshots[inv.input_snapshot_id]
    assert inputs.representation == 'items=[1, 2], rest=(3,), scale=5, extra={"flag": True}'
    call = next(e for e in t.events if e.invocation_id == inv.id and e.type == "call")
    assert call.snapshot_id == inv.input_snapshot_id
    (main,) = t.by_name("main")
    assert snapshots[main.input_snapshot_id].representation == ""


def test_methods_capture_self_without_repr(trace) -> None:
    t = trace(
        """
class Box:
    def __init__(self):
        self.v = 1
    def __repr__(self):
        raise AssertionError
    def get(self, k):
        return k

def main():
    return Box().get("k")
"""
    )
    (get,) = t.by_name("Box.get")
    snapshots = {
        r.snapshot.id: r.snapshot for r in t.recorder.records if isinstance(r, SnapshotRecord)
    }
    assert snapshots[get.input_snapshot_id].representation == 'self=<Box v=1>, k="k"'
