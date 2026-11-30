"""End to end: run an example test in a subprocess and read back its trace (M2 acceptance)."""

from pathlib import Path

import pytest

from rho_tracecanvas_agent.contracts import (
    SCHEMA_VERSION,
    EventRecord,
    IncompatibleTraceVersion,
    InvocationRecord,
    SnapshotRecord,
    SymbolRecord,
    read_trace,
)
from rho_tracecanvas_agent.runner import run_test

EXAMPLE = Path(__file__).resolve().parents[2] / "examples" / "basic_project"


def record(node: str, out: Path, root: Path = EXAMPLE, **kwargs):
    result = run_test(root, node, out, **kwargs)
    assert result.trace_path is not None, result.process.output
    header, records = read_trace(result.trace_path)
    records = list(records)
    symbols = {r.symbol.id: r.symbol for r in records if isinstance(r, SymbolRecord)}
    invocations = {
        r.invocation.id: r.invocation for r in records if isinstance(r, InvocationRecord)
    }
    snapshots = {r.snapshot.id: r.snapshot for r in records if isinstance(r, SnapshotRecord)}
    events = [r.event for r in records if isinstance(r, EventRecord)]
    return result, header, symbols, invocations, snapshots, events


def name(symbols, inv) -> str:
    return symbols[inv.symbol_id].qualified_name


def test_passing_test_trace(tmp_path: Path) -> None:
    node = "tests/test_checkout.py::test_checkout_totals_an_order"
    result, header, symbols, invs, snaps, events = record(node, tmp_path, run_id="run-1")
    assert result.outcome == "passed"
    assert header.schema_version == SCHEMA_VERSION
    run = header.run
    assert (run.id, run.test_id, run.status) == ("run-1", node, "passed")
    assert run.metadata["phases"] == ["call"]
    assert int(run.end_time_ns) >= int(run.start_time_ns)

    by_name = {name(symbols, i): i for i in invs.values()}
    test_inv = by_name["test_checkout_totals_an_order"]
    assert test_inv.parent_invocation_id is None
    checkout = by_name["checkout"]
    assert invs[checkout.parent_invocation_id].id == test_inv.id
    for child in ("parse_order", "validate_order", "price_order"):
        assert by_name[child].parent_invocation_id == checkout.id
    assert symbols[checkout.symbol_id].file_path == "orders/checkout.py"
    assert snaps[checkout.input_snapshot_id].representation.startswith(
        'raw_order={"customer": "ada"'
    )
    assert snaps[checkout.output_snapshot_id].value["type"] == "Receipt"
    statuses = {name(symbols, i): i.status for i in invs.values()}
    assert statuses.pop("subtotal.<locals>.<genexpr>") == "incomplete"  # generators unsupported
    assert set(statuses.values()) == {"returned"}
    # Only project code: no pytest, stdlib or decimal internals.
    assert {s.file_path.split("/")[0] for s in symbols.values()} == {"orders", "tests"}
    assert [e.sequence for e in events] == list(range(1, len(events) + 1))


def test_expected_exception_trace(tmp_path: Path) -> None:
    node = "tests/test_checkout.py::test_empty_order_is_rejected"
    _, header, symbols, invs, snaps, events = record(node, tmp_path)
    assert header.run.status == "passed"  # pytest.raises: test passes, invocations raised
    by_name = {name(symbols, i): i for i in invs.values()}
    assert by_name["validate_order"].status == "raised"
    assert by_name["checkout"].status == "raised"
    assert by_name["test_empty_order_is_rejected"].status == "returned"
    exc = snaps[by_name["validate_order"].exception_snapshot_id]
    assert exc.value["type"] == "InvalidOrder"
    assert exc.value["message"] == "order has no line items"
    assert any(e.type == "unwind" and e.invocation_id == by_name["checkout"].id for e in events)


def test_failing_test_status(tmp_path: Path) -> None:
    (tmp_path / "test_f.py").write_text(
        "def helper():\n    return 1\n\ndef test_f():\n    assert helper() == 2\n"
    )
    _, header, symbols, invs, _, _ = record("test_f.py::test_f", tmp_path / "out", root=tmp_path)
    assert header.run.status == "failed"
    assert {name(symbols, i): i.status for i in invs.values()} == {
        "helper": "returned",
        "test_f": "raised",
    }


def test_setup_error_and_skip_status(tmp_path: Path) -> None:
    (tmp_path / "test_s.py").write_text(
        "import pytest\n\n@pytest.fixture\ndef broken():\n    raise RuntimeError\n\n"
        "def test_err(broken):\n    pass\n\ndef test_skip():\n    pytest.skip('x')\n"
    )
    _, header, _, invs, _, _ = record("test_s.py::test_err", tmp_path / "a", root=tmp_path)
    assert header.run.status == "error" and not invs
    _, header, _, _, _, _ = record("test_s.py::test_skip", tmp_path / "b", root=tmp_path)
    assert header.run.status == "incomplete"
    assert header.run.metadata["outcomes"]["call"] == "skipped"


def test_rejects_recording_several_tests(tmp_path: Path) -> None:
    result = run_test(EXAMPLE, "tests/test_checkout.py", tmp_path)
    assert result.trace_path is None
    assert "one test at a time" in result.process.output


def test_reader_rejects_other_major_versions(tmp_path: Path) -> None:
    node = "tests/test_checkout.py::test_region_tax"
    result = run_test(EXAMPLE, node, tmp_path)
    text = result.trace_path.read_text().replace(
        f'"schemaVersion":"{SCHEMA_VERSION}"', '"schemaVersion":"2.0.0"', 1
    )
    result.trace_path.write_text(text)
    with pytest.raises(IncompatibleTraceVersion):
        read_trace(result.trace_path)
    assert not (tmp_path / "trace.partial").exists()
