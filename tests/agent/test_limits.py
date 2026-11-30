from pathlib import Path

from rho_tracecanvas_agent.contracts import EventRecord, InvocationRecord, read_trace
from rho_tracecanvas_agent.runner import run_test
from rho_tracecanvas_agent.serialization import SnapshotLimits, Snapshotter
from rho_tracecanvas_agent.tracing.recorder import Recorder, RecordingLimits
from rho_tracecanvas_agent.tracing.source_filter import SourceFilter

LOOP = """
def step(i):
    return i

def main():
    return sum(step(i) for i in range(1000))
"""


def _trace_with(trace_fixture, monkeypatch, limits: RecordingLimits, source: str = LOOP):
    original = Recorder.__init__

    def init(self, *args, **kwargs):
        kwargs["limits"] = limits
        original(self, *args, **kwargs)

    monkeypatch.setattr(Recorder, "__init__", init)
    return trace_fixture(source)


def test_event_limit_stops_recording_but_not_the_code(trace, monkeypatch) -> None:
    t = _trace_with(trace, monkeypatch, RecordingLimits(max_events=50))
    assert t.result == sum(range(1000))  # the traced code finished normally
    assert t.recorder.truncation.reason == "max_events"
    assert len(t.events) == 50
    statuses = [i.status for i in t.invocations]
    assert "incomplete" in statuses  # main never returned while recording
    # Every invocation that has a call event is closed exactly once.
    called = {e.invocation_id for e in t.events if e.type == "call"}
    assert called == {i.id for i in t.invocations}


def test_byte_limit_counts_snapshot_sizes(trace, monkeypatch) -> None:
    source = (
        "def big(x):\n    return x\n\n"
        "def main():\n    return [big('x' * 1500) for _ in range(50)]\n"
    )
    t = _trace_with(trace, monkeypatch, RecordingLimits(max_trace_bytes=20_000), source)
    assert t.recorder.truncation.reason == "max_trace_bytes"
    assert t.recorder.estimated_bytes <= 20_000
    assert len(t.result) == 50


def test_within_limits_is_not_truncated(trace) -> None:
    t = trace(LOOP)
    assert t.recorder.truncation is None
    assert len(t.by_name("step")) == 1000


def test_snapshot_limits_are_configurable(tmp_path: Path) -> None:
    recorder = Recorder(
        "r", SourceFilter(tmp_path), snapshotter=Snapshotter(SnapshotLimits(max_items=2))
    )
    snap = recorder.snapshotter.value([1, 2, 3])
    assert snap.truncated and len(snap.value["items"]) == 2


def test_truncated_trace_file_is_marked_incomplete(tmp_path: Path) -> None:
    (tmp_path / "test_l.py").write_text(LOOP + "\n\ndef test_l():\n    assert main() == 499500\n")
    result = run_test(
        tmp_path,
        "test_l.py::test_l",
        tmp_path / "out",
        extra_args=["--rho-tracecanvas-max-events=20"],
    )
    assert result.outcome == "passed"  # the test itself is unaffected
    header, records = read_trace(result.trace_path)
    records = list(records)
    assert header.run.status == "incomplete"
    assert header.run.metadata["truncated"] == {
        "reason": "max_events",
        "limit": 20,
        "atSequence": 20,
    }
    assert sum(isinstance(r, EventRecord) for r in records) == 20
    assert any(
        isinstance(r, InvocationRecord) and r.invocation.status == "incomplete" for r in records
    )
