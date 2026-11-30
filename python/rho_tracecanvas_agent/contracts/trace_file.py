"""Trace file format: JSON Lines.

The first line is a ``TraceHeader``. Every later line is one ``TraceRecord``,
tagged by ``kind``. Records may appear in any order except that a snapshot or
symbol should be written before the first record that references it.
"""

from __future__ import annotations

from collections.abc import Iterable, Iterator
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, TypeAdapter

from rho_tracecanvas_agent.contracts.models import (
    SCHEMA_VERSION,
    Contract,
    ExecutionRun,
    Invocation,
    Symbol,
    TraceEvent,
    ValueSnapshot,
)


class IncompatibleTraceVersion(ValueError):
    pass


class TraceHeader(Contract):
    kind: Literal["header"] = "header"
    schema_version: str = SCHEMA_VERSION
    run: ExecutionRun


class SymbolRecord(Contract):
    kind: Literal["symbol"] = "symbol"
    symbol: Symbol


class InvocationRecord(Contract):
    kind: Literal["invocation"] = "invocation"
    invocation: Invocation


class EventRecord(Contract):
    kind: Literal["event"] = "event"
    event: TraceEvent


class SnapshotRecord(Contract):
    kind: Literal["snapshot"] = "snapshot"
    snapshot: ValueSnapshot


class SourceRecord(Contract):
    """The text of a recorded source file as it was when the run finished.

    Lets viewers show the code that ran even after the workspace changes.
    ``content`` is omitted when the file was too large to embed.
    """

    kind: Literal["source"] = "source"
    path: str
    sha256: str
    content: str | None = None


TraceRecord = Annotated[
    SymbolRecord | InvocationRecord | EventRecord | SnapshotRecord | SourceRecord,
    Field(discriminator="kind"),
]

_record_adapter: TypeAdapter[TraceRecord] = TypeAdapter(TraceRecord)


def _major(version: str) -> str:
    return version.split(".", 1)[0]


def write_trace(path: Path, header: TraceHeader, records: Iterable[TraceRecord]) -> None:
    with path.open("w", encoding="utf-8") as fh:
        fh.write(header.model_dump_json(exclude_none=True) + "\n")
        for record in records:
            fh.write(record.model_dump_json(exclude_none=True) + "\n")


def read_trace(path: Path) -> tuple[TraceHeader, Iterator[TraceRecord]]:
    """Read a trace, validating the header eagerly and records lazily."""
    with path.open("r", encoding="utf-8") as fh:
        first = fh.readline()
    if not first:
        raise ValueError(f"Empty trace file: {path}")
    header = TraceHeader.model_validate_json(first)
    if _major(header.schema_version) != _major(SCHEMA_VERSION):
        raise IncompatibleTraceVersion(
            f"Trace schema {header.schema_version} is not compatible with {SCHEMA_VERSION}"
        )

    def records() -> Iterator[TraceRecord]:
        with path.open("r", encoding="utf-8") as fh:
            next(fh)  # header
            for line in fh:
                if line.strip():
                    yield _record_adapter.validate_json(line)

    return header, records()
