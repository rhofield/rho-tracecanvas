"""Turn live Python values into bounded JSON trees at capture time.

Snapshots never keep references to the original objects, so later in-place
mutation cannot change them. To avoid running user code, the serializer does
not call ``repr``/``str`` on arbitrary objects, does not evaluate properties,
and reads containers through the built-in base-class methods rather than
overridden ones.

Node shapes (every node has ``type``; ``kind`` is set for non-primitives)::

    {"type": "int", "value": 3}
    {"type": "str", "value": "abc", "length": 9000, "truncated": true}
    {"type": "list", "kind": "sequence", "items": [...], "length": 120, "truncated": true}
    {"type": "dict", "kind": "mapping", "entries": [{"key": node, "value": node}], "length": 2}
    {"type": "Order", "kind": "dataclass", "module": "orders.models", "fields": {"name": node}}
    {"type": "Color", "kind": "enum", "module": "...", "value": "RED"}
    {"type": "Widget", "kind": "object", "module": "..."}
    {"type": "list", "kind": "cycle"} | {"type": "dict", "kind": "depth_limit"}
    {"type": "str", "kind": "redacted"}
"""

from __future__ import annotations

import dataclasses
import datetime as dt
import enum
import json
import math
import re
import uuid
from collections.abc import Mapping
from decimal import Decimal
from fractions import Fraction
from pathlib import PurePath
from typing import Any

from codeflow_agent.contracts import ValueSnapshot

Node = dict[str, Any]


@dataclasses.dataclass(frozen=True)
class SnapshotLimits:
    max_depth: int = 5
    max_items: int = 100
    max_string: int = 2000
    max_snapshot_bytes: int = 64 * 1024


DEFAULT_LIMITS = SnapshotLimits()

SENSITIVE_KEY = re.compile(
    r"pass(word|wd)?|secret|token|api[_-]?key|auth(orization)?|cookie|credential|private[_-]?key"
    r"|session[_-]?id",
    re.IGNORECASE,
)

# Exact types whose str() is implemented by the standard library, so safe to call.
_STRINGIFIED: tuple[type, ...] = (
    Decimal,
    Fraction,
    uuid.UUID,
    dt.datetime,
    dt.date,
    dt.time,
    dt.timedelta,
)


def _qualname(cls: type) -> str:
    return getattr(cls, "__qualname__", cls.__name__)


def _is_sensitive(key: object) -> bool:
    return isinstance(key, str) and SENSITIVE_KEY.search(key) is not None


class _Walk:
    def __init__(self, limits: SnapshotLimits) -> None:
        self.limits = limits
        self.truncated = False
        self.redacted = False
        self._active: set[int] = set()

    def redact(self, value: object) -> Node:
        self.redacted = True
        return {"type": _qualname(type(value)), "kind": "redacted"}

    def node(self, value: object, depth: int) -> Node:
        cls = type(value)
        if value is None:
            return {"type": "NoneType", "value": None}
        if cls is bool or cls is int:
            return {"type": cls.__name__, "value": value}
        if cls is float:
            assert isinstance(value, float)
            return {"type": "float", "value": value if math.isfinite(value) else str(value)}
        if cls is str:
            assert isinstance(value, str)
            return self._string(value)
        if cls in (bytes, bytearray):
            assert isinstance(value, bytes | bytearray)
            n = self.limits.max_string // 2
            if len(value) > n:
                self.truncated = True
            return {"type": cls.__name__, "value": bytes(value[:n]).hex(), "length": len(value)}
        if cls in _STRINGIFIED or isinstance(value, PurePath):
            return {"type": _qualname(cls), "value": str(value)}
        if isinstance(value, enum.Enum):
            return {
                "type": _qualname(cls),
                "kind": "enum",
                "module": cls.__module__,
                "value": value.name,
            }

        container = isinstance(value, list | tuple | set | frozenset | dict) or (
            dataclasses.is_dataclass(value) and not isinstance(value, type)
        )
        if not container:
            return {"type": _qualname(cls), "kind": "object", "module": cls.__module__}
        if id(value) in self._active:
            return {"type": _qualname(cls), "kind": "cycle"}
        if depth >= self.limits.max_depth:
            self.truncated = True
            return {"type": _qualname(cls), "kind": "depth_limit"}
        self._active.add(id(value))
        try:
            if isinstance(value, dict):
                return self._mapping(value, depth)
            if isinstance(value, list | tuple | set | frozenset):
                return self._sequence(value, depth)
            return self._dataclass(value, depth)
        finally:
            self._active.discard(id(value))

    def _string(self, value: str) -> Node:
        node: Node = {"type": "str", "value": value}
        if len(value) > self.limits.max_string:
            self.truncated = True
            node.update(value=value[: self.limits.max_string], length=len(value), truncated=True)
        return node

    def _bounded(self, node: Node, length: int) -> Node:
        node["length"] = length
        if length > self.limits.max_items:
            self.truncated = True
            node["truncated"] = True
        return node

    def _sequence(self, value: Any, depth: int) -> Node:
        cls = type(value)
        base = next(b for b in (list, tuple, set, frozenset) if isinstance(value, b))
        raw = list(base.__iter__(value))
        items = [self.node(v, depth + 1) for v in raw[: self.limits.max_items]]
        if base in (set, frozenset):  # make set order deterministic
            items.sort(key=lambda n: json.dumps(n, sort_keys=True, default=str))
        return self._bounded({"type": _qualname(cls), "kind": "sequence", "items": items}, len(raw))

    def _mapping(self, value: dict[Any, Any], depth: int) -> Node:
        pairs = list(dict.items(value))
        entries = []
        for key, val in pairs[: self.limits.max_items]:
            entries.append(
                {
                    "key": self.node(key, depth + 1),
                    "value": self.redact(val) if _is_sensitive(key) else self.node(val, depth + 1),
                }
            )
        return self._bounded(
            {"type": _qualname(type(value)), "kind": "mapping", "entries": entries}, len(pairs)
        )

    def _dataclass(self, value: Any, depth: int) -> Node:
        fields: dict[str, Node] = {}
        for f in dataclasses.fields(value)[: self.limits.max_items]:
            try:
                raw = object.__getattribute__(value, f.name)
            except AttributeError:
                continue
            fields[f.name] = (
                self.redact(raw) if _is_sensitive(f.name) else self.node(raw, depth + 1)
            )
        cls = type(value)
        return {
            "type": _qualname(cls),
            "kind": "dataclass",
            "module": cls.__module__,
            "fields": fields,
        }

    def named(self, values: Mapping[str, object]) -> Node:
        fields = {
            name: self.redact(v) if _is_sensitive(name) else self.node(v, 1)
            for name, v in values.items()
        }
        return {"type": "arguments", "kind": "arguments", "fields": fields}


def preview(node: Node, limit: int = 200) -> str:
    """A short human-readable rendering of a node, built only from the snapshot."""
    text = _preview(node)
    return text if len(text) <= limit else text[: limit - 1] + "…"


def _preview(node: Node) -> str:
    kind = node.get("kind")
    more = ", …" if node.get("truncated") else ""
    if kind is None:
        if node["type"] == "str":
            return json.dumps(node["value"]) + ("…" if node.get("truncated") else "")
        if node["type"] in ("bytes", "bytearray"):
            return f"<{node['type']} len={node['length']}>"
        return str(node["value"]) if node["type"] != "NoneType" else "None"
    if kind == "sequence":
        inner = ", ".join(_preview(i) for i in node["items"]) + more
        if node["type"] == "tuple":
            return f"({inner}{',' if node['length'] == 1 else ''})"
        if node["type"] in ("set", "frozenset"):
            return "{" + inner + "}" if inner else f"{node['type']}()"
        return f"[{inner}]"
    if kind == "mapping":
        inner = ", ".join(f"{_preview(e['key'])}: {_preview(e['value'])}" for e in node["entries"])
        return "{" + inner + more + "}"
    if kind in ("dataclass", "arguments"):
        inner = ", ".join(f"{k}={_preview(v)}" for k, v in node["fields"].items())
        return inner if kind == "arguments" else f"{node['type']}({inner})"
    if kind == "enum":
        return f"{node['type']}.{node['value']}"
    if kind == "exception":
        return f"{node['type']}({json.dumps(node['message']) if node['message'] else ''})"
    if kind == "redacted":
        return "<redacted>"
    if kind == "cycle":
        return "<cycle>"
    if kind == "depth_limit":
        return f"<{node['type']} …>"
    return f"<{node['type']} object>"


def _exception_message(exc: BaseException) -> str | None:
    """``str(exc)`` only when that cannot run user code; otherwise ``None``."""
    if not all(type(a) in (str, int, float, bool, type(None)) for a in exc.args):
        return None
    if type(exc).__str__ is BaseException.__str__:
        return BaseException.__str__(exc)
    if type(exc).__module__ == "builtins":
        return str(exc)  # C-implemented __str__ (KeyError, OSError, ...)
    return None


class Snapshotter:
    """Creates ``ValueSnapshot`` records with sequential ids."""

    def __init__(self, limits: SnapshotLimits = DEFAULT_LIMITS, prefix: str = "snap") -> None:
        self.limits = limits
        self.prefix = prefix
        self._count = 0

    def value(self, value: object) -> ValueSnapshot:
        walk = _Walk(self.limits)
        return self._finish(walk, walk.node(value, 0))

    def arguments(self, values: Mapping[str, object]) -> ValueSnapshot:
        walk = _Walk(self.limits)
        return self._finish(walk, walk.named(values))

    def exception(
        self, exc: BaseException, frames: list[dict[str, Any]] | None = None
    ) -> ValueSnapshot:
        """Type, message, args and traceback frames (innermost last) of an exception."""
        walk = _Walk(self.limits)
        cls = type(exc)
        node: Node = {
            "type": _qualname(cls),
            "kind": "exception",
            "module": cls.__module__,
            "message": _exception_message(exc),
            "args": walk.node(exc.args, 1),
        }
        if frames:
            node["traceback"] = frames[-self.limits.max_items :]
            node["location"] = frames[-1]
        cause = exc.__cause__ or (None if exc.__suppress_context__ else exc.__context__)
        if cause is not None:
            node["cause"] = {"type": _qualname(type(cause)), "message": _exception_message(cause)}
        return self._finish(walk, node)

    def _finish(self, walk: _Walk, node: Node) -> ValueSnapshot:
        self._count += 1
        encoded = json.dumps(node, separators=(",", ":"))
        truncated = walk.truncated
        if len(encoded) > self.limits.max_snapshot_bytes:
            truncated = True
            node = {"type": node["type"], "kind": "size_limit", "sizeBytes": len(encoded)}
        return ValueSnapshot(
            id=f"{self.prefix}-{self._count}",
            type=node["type"],
            representation=preview(node),
            encoding="json",
            value=node,
            size_bytes=len(encoded),
            truncated=truncated,
            redacted=walk.redacted,
        )
