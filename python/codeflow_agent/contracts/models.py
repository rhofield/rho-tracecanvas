"""Canonical data model (implementation plan section 6).

Field names are snake_case in Python and camelCase on the wire. Nanosecond
timestamps are strings so JavaScript never loses precision.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

# Bump the major version for breaking changes; readers reject other majors.
SCHEMA_VERSION = "1.0.0"

SymbolKind = Literal["function", "method", "class", "module"]
InvocationStatus = Literal["running", "returned", "raised", "incomplete"]
RunStatus = Literal["recording", "passed", "failed", "error", "incomplete"]
TraceEventType = Literal[
    "call", "return", "exception", "unwind", "branch", "line", "mutation", "suspend", "resume"
]


class Contract(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        serialize_by_alias=True,
        extra="forbid",
        frozen=True,
    )


class Symbol(Contract):
    """A function, method, class or module definition."""

    id: str
    revision_id: str
    language: str
    name: str
    qualified_name: str
    kind: SymbolKind
    file_path: str
    start_line: int
    end_line: int
    signature: str | None = None
    docstring: str | None = None
    parent_symbol_id: str | None = None


class ExecutionRun(Contract):
    """One recorded test execution."""

    id: str
    workspace_id: str
    test_id: str
    status: RunStatus
    start_time_ns: str
    end_time_ns: str | None = None
    python_version: str | None = None
    metadata: dict[str, Any] | None = None


class Invocation(Contract):
    """One execution of a function."""

    id: str
    run_id: str
    symbol_id: str
    parent_invocation_id: str | None = None
    call_site_id: str | None = None
    start_time_ns: str
    end_time_ns: str | None = None
    input_snapshot_id: str | None = None
    output_snapshot_id: str | None = None
    exception_snapshot_id: str | None = None
    status: InvocationStatus
    thread_id: str
    task_id: str | None = None


class TraceEvent(Contract):
    """An individual event in an execution, ordered by ``sequence``."""

    id: str
    run_id: str
    sequence: int
    timestamp_ns: str
    type: TraceEventType
    invocation_id: str
    symbol_id: str
    parent_invocation_id: str | None = None
    line: int | None = None
    snapshot_id: str | None = None
    metadata: dict[str, Any] | None = None


class ValueSnapshot(Contract):
    """An immutable capture of an argument, return value or exception."""

    id: str
    type: str
    representation: str
    encoding: Literal["json", "summary", "artifact"]
    value: Any = None
    size_bytes: int | None = None
    truncated: bool
    redacted: bool
    metadata: dict[str, Any] | None = None
