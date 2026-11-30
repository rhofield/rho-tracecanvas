"""Write the JSON Schema for the trace contracts.

python -m rho_tracecanvas_agent.contracts.export_schema OUTPUT_DIR
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

from pydantic import BaseModel
from pydantic.json_schema import GenerateJsonSchema, models_json_schema
from pydantic_core import core_schema

from rho_tracecanvas_agent.contracts.models import (
    SCHEMA_VERSION,
    ExecutionRun,
    Invocation,
    Symbol,
    TraceEvent,
    ValueSnapshot,
)
from rho_tracecanvas_agent.contracts.trace_file import (
    EventRecord,
    InvocationRecord,
    SnapshotRecord,
    SourceRecord,
    SymbolRecord,
    TraceHeader,
)

MODELS: list[type[BaseModel]] = [
    Symbol,
    ExecutionRun,
    Invocation,
    TraceEvent,
    ValueSnapshot,
    TraceHeader,
    SymbolRecord,
    InvocationRecord,
    EventRecord,
    SnapshotRecord,
    SourceRecord,
]


class _ContractSchema(GenerateJsonSchema):
    """Schema tuned for the wire format.

    Optional fields are omitted rather than sent as null (``exclude_none``), so
    drop ``null`` from their types. Fields with a non-null default (such as
    record ``kind`` tags) are always written, so mark them required. Property
    titles only add noise to generated types.
    """

    def nullable_schema(self, schema: core_schema.NullableSchema) -> dict[str, Any]:
        return self.generate_inner(schema["schema"])

    def field_title_should_be_set(self, schema: Any) -> bool:
        return False

    def default_schema(self, schema: core_schema.WithDefaultSchema) -> dict[str, Any]:
        result = super().default_schema(schema)
        if result.get("default", ...) is None:
            result.pop("default")
        return result

    def model_schema(self, schema: core_schema.ModelSchema) -> dict[str, Any]:
        result = super().model_schema(schema)
        # exclude_none still writes fields with a non-null default (kind, schemaVersion).
        always_written = [
            name for name, prop in result.get("properties", {}).items() if "default" in prop
        ]
        if always_written:
            result["required"] = sorted({*result.get("required", []), *always_written})
        return result


def build_schema() -> dict[str, Any]:
    _, schema = models_json_schema(
        [(model, "serialization") for model in MODELS],
        ref_template="#/$defs/{model}",
        schema_generator=_ContractSchema,
    )
    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": f"https://tracecanvas.local/schemas/trace/v{SCHEMA_VERSION.split('.')[0]}.json",
        "title": "TraceLine",
        "description": (
            f"One line of a TraceCanvas JSONL trace file, schema version {SCHEMA_VERSION}. "
            "The first line is a TraceHeader; the rest are records tagged by kind."
        ),
        "oneOf": [
            {"$ref": f"#/$defs/{model.__name__}"}
            for model in (
                TraceHeader,
                SymbolRecord,
                InvocationRecord,
                EventRecord,
                SnapshotRecord,
                SourceRecord,
            )
        ],
        "x-schema-version": SCHEMA_VERSION,
        "$defs": schema["$defs"],
    }


def render() -> str:
    return json.dumps(build_schema(), indent=2, sort_keys=True) + "\n"


def schema_filename() -> str:
    return f"trace.v{SCHEMA_VERSION.split('.')[0]}.schema.json"


def main(argv: list[str]) -> int:
    out_dir = Path(argv[0]) if argv else Path("packages/contracts/schemas")
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / schema_filename()).write_text(render(), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
