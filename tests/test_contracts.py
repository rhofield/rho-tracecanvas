import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from rho_tracecanvas_agent.contracts import (
    SCHEMA_VERSION,
    EventRecord,
    ExecutionRun,
    IncompatibleTraceVersion,
    Invocation,
    InvocationRecord,
    SnapshotRecord,
    Symbol,
    SymbolRecord,
    TraceEvent,
    TraceHeader,
    ValueSnapshot,
    export_schema,
    read_trace,
    write_trace,
)

REPO = Path(__file__).resolve().parents[1]
SCHEMA_DIR = REPO / "packages" / "contracts" / "schemas"


def _sample_records():
    run = ExecutionRun(
        id="run-1",
        workspace_id="ws-1",
        test_id="tests/test_x.py::test_y",
        status="passed",
        start_time_ns="1700000000000000000",
    )
    symbol = Symbol(
        id="sym-1",
        revision_id="rev-1",
        language="python",
        name="predict",
        qualified_name="app.model.predict",
        kind="function",
        file_path="app/model.py",
        start_line=10,
        end_line=20,
    )
    snapshot = ValueSnapshot(
        id="snap-1",
        type="int",
        representation="42",
        encoding="json",
        value=42,
        truncated=False,
        redacted=False,
    )
    invocation = Invocation(
        id="inv-1",
        run_id="run-1",
        symbol_id="sym-1",
        start_time_ns="1700000000000000001",
        end_time_ns="1700000000000000009",
        output_snapshot_id="snap-1",
        status="returned",
        thread_id="main",
    )
    event = TraceEvent(
        id="evt-1",
        run_id="run-1",
        sequence=0,
        timestamp_ns="1700000000000000001",
        type="call",
        invocation_id="inv-1",
        symbol_id="sym-1",
    )
    header = TraceHeader(run=run)
    records = [
        SymbolRecord(symbol=symbol),
        SnapshotRecord(snapshot=snapshot),
        InvocationRecord(invocation=invocation),
        EventRecord(event=event),
    ]
    return header, records


def test_trace_round_trip(tmp_path: Path) -> None:
    header, records = _sample_records()
    path = tmp_path / "trace.jsonl"
    write_trace(path, header, records)

    read_header, read_records = read_trace(path)
    assert read_header == header
    assert list(read_records) == records


def test_wire_format_is_camel_case_without_nulls(tmp_path: Path) -> None:
    header, records = _sample_records()
    path = tmp_path / "trace.jsonl"
    write_trace(path, header, records)

    lines = [json.loads(line) for line in path.read_text().splitlines()]
    assert lines[0] == {
        "kind": "header",
        "schemaVersion": SCHEMA_VERSION,
        "run": {
            "id": "run-1",
            "workspaceId": "ws-1",
            "testId": "tests/test_x.py::test_y",
            "status": "passed",
            "startTimeNs": "1700000000000000000",
        },
    }
    assert lines[3]["invocation"]["outputSnapshotId"] == "snap-1"
    assert "parentInvocationId" not in lines[3]["invocation"]


def test_rejects_other_major_version(tmp_path: Path) -> None:
    header, _ = _sample_records()
    path = tmp_path / "trace.jsonl"
    data = header.model_dump(exclude_none=True)
    data["schemaVersion"] = "2.0.0"
    path.write_text(json.dumps(data) + "\n")
    with pytest.raises(IncompatibleTraceVersion):
        read_trace(path)


def test_accepts_newer_minor_version(tmp_path: Path) -> None:
    header, _ = _sample_records()
    path = tmp_path / "trace.jsonl"
    data = header.model_dump(exclude_none=True)
    data["schemaVersion"] = "1.9.0"
    path.write_text(json.dumps(data) + "\n")
    read_header, records = read_trace(path)
    assert read_header.schema_version == "1.9.0"
    assert list(records) == []


def test_rejects_unknown_fields_and_kinds(tmp_path: Path) -> None:
    with pytest.raises(ValidationError):
        ValueSnapshot.model_validate(
            {
                "id": "s",
                "type": "int",
                "representation": "1",
                "encoding": "json",
                "truncated": False,
                "redacted": False,
                "surprise": True,
            }
        )
    header, _ = _sample_records()
    path = tmp_path / "trace.jsonl"
    path.write_text(header.model_dump_json() + "\n" + json.dumps({"kind": "bogus"}) + "\n")
    _, records = read_trace(path)
    with pytest.raises(ValidationError):
        list(records)


def test_committed_schema_is_up_to_date() -> None:
    committed = (SCHEMA_DIR / export_schema.schema_filename()).read_text()
    assert committed == export_schema.render(), (
        "Schema is stale. Run: npm run generate --workspace @rho-tracecanvas/contracts"
    )
