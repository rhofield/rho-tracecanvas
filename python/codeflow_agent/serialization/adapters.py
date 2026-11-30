"""Type-specific serializers plugged into the snapshot walk (plan section 7.4).

An adapter turns one family of values into a snapshot node. Adapters for
third-party libraries never import those libraries: a value can only be a
NumPy array if NumPy is already in ``sys.modules``. Adapters read data
through the library's own accessors (which are not user code) and always
bound what they copy.
"""

from __future__ import annotations

import sys
from typing import TYPE_CHECKING, Any, Protocol

if TYPE_CHECKING:
    from codeflow_agent.serialization.snapshot import Node, Walk

# Rows/elements copied into a sample, on top of the walk's own limits.
SAMPLE_ITEMS = 10


class ValueAdapter(Protocol):
    """Serializes one family of values; tried in order before the generic rules."""

    def supports(self, value: object) -> bool: ...

    def node(self, value: Any, walk: Walk, depth: int) -> Node: ...


def _class(module: str, name: str) -> type | None:
    mod = sys.modules.get(module)
    cls = getattr(mod, name, None) if mod is not None else None
    return cls if isinstance(cls, type) else None


def _header(value: object, kind: str) -> Node:
    cls = type(value)
    name = getattr(cls, "__qualname__", cls.__name__)
    return {"type": name, "kind": kind, "module": cls.__module__}


def _shape(value: Any) -> list[int]:
    return [int(n) for n in tuple(value.shape)]


class PydanticAdapter:
    """Declared fields of a Pydantic model, read from ``__dict__`` (no validators run)."""

    def supports(self, value: object) -> bool:
        base = _class("pydantic", "BaseModel")
        return base is not None and isinstance(value, base)

    def node(self, value: Any, walk: Walk, depth: int) -> Node:
        cls = type(value)
        declared = getattr(cls, "model_fields", None) or getattr(cls, "__fields__", {})
        data = object.__getattribute__(value, "__dict__")
        values = {name: data[name] for name in declared if name in data}
        return {**_header(value, "model"), "fields": walk.fields(values, depth)}


class NumpyAdapter:
    """Shape, dtype and a small flattened sample of an array; NumPy scalars as values."""

    def supports(self, value: object) -> bool:
        array, scalar = _class("numpy", "ndarray"), _class("numpy", "generic")
        return any(c is not None and isinstance(value, c) for c in (array, scalar))

    def node(self, value: Any, walk: Walk, depth: int) -> Node:
        scalar = _class("numpy", "generic")
        if scalar is not None and isinstance(value, scalar):
            node = walk.node(value.item(), depth)
            return {**node, "type": f"numpy.{type(value).__name__}"}
        size = int(value.size)
        limit = min(SAMPLE_ITEMS, walk.limits.max_items)
        sample = value.reshape(-1)[:limit].tolist() if value.dtype.kind in "biufcUS" else None
        node: Node = {
            **_header(value, "array"),
            "shape": _shape(value),
            "dtype": str(value.dtype),
            "size": size,
        }
        if sample is not None:
            node["sample"] = [walk.node(v, depth + 1) for v in sample]
            node["truncated"] = size > len(sample)
        return node


class PandasAdapter:
    """Columns, shape, dtypes and the first rows of a DataFrame or Series."""

    def supports(self, value: object) -> bool:
        frame, series = _class("pandas", "DataFrame"), _class("pandas", "Series")
        return any(c is not None and isinstance(value, c) for c in (frame, series))

    def node(self, value: Any, walk: Walk, depth: int) -> Node:
        rows = min(SAMPLE_ITEMS, walk.limits.max_items)
        head = value.head(rows)
        if value.ndim == 1:
            return {
                **_header(value, "series"),
                "shape": _shape(value),
                "dtype": str(value.dtype),
                "name": None if value.name is None else str(value.name),
                "sample": [walk.node(v, depth + 1) for v in head.tolist()],
                "truncated": len(value) > rows,
            }
        columns = [str(c) for c in list(value.columns)[: walk.limits.max_items]]
        records = head.iloc[:, : len(columns)].to_dict("records")
        return {
            **_header(value, "dataframe"),
            "shape": _shape(value),
            "columns": columns,
            "dtypes": [str(d) for d in list(value.dtypes)[: len(columns)]],
            "sample": [
                walk.fields({str(k): v for k, v in row.items()}, depth + 1) for row in records
            ],
            "truncated": len(value) > rows or len(value.columns) > len(columns),
        }


class TorchAdapter:
    """Shape, dtype and device of a tensor; a sample only for small CPU tensors."""

    def supports(self, value: object) -> bool:
        tensor = _class("torch", "Tensor")
        return tensor is not None and isinstance(value, tensor)

    def node(self, value: Any, walk: Walk, depth: int) -> Node:
        node: Node = {
            **_header(value, "tensor"),
            "shape": _shape(value),
            "dtype": str(value.dtype),
            "device": str(value.device),
            "size": int(value.numel()),
        }
        if node["device"] == "cpu" and not getattr(value, "is_sparse", False):
            limit = min(SAMPLE_ITEMS, walk.limits.max_items)
            sample = value.detach().reshape(-1)[:limit].tolist()
            node["sample"] = [walk.node(v, depth + 1) for v in sample]
            node["truncated"] = node["size"] > len(sample)
        return node


BUILTIN_ADAPTERS: tuple[ValueAdapter, ...] = (
    PydanticAdapter(),
    NumpyAdapter(),
    PandasAdapter(),
    TorchAdapter(),
)
