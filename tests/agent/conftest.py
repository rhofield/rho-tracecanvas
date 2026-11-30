import importlib.util
import itertools
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from rho_tracecanvas_agent.contracts import EventRecord, InvocationRecord, SymbolRecord
from rho_tracecanvas_agent.tracing.recorder import Recorder
from rho_tracecanvas_agent.tracing.source_filter import SourceFilter

_counter = itertools.count()


class Traced:
    def __init__(self, recorder: Recorder, result: Any, error: BaseException | None) -> None:
        self.recorder = recorder
        self.result = result
        self.error = error
        records = recorder.records
        self.events = [r.event for r in records if isinstance(r, EventRecord)]
        self.invocations = [r.invocation for r in records if isinstance(r, InvocationRecord)]
        self.symbols = {r.symbol.id: r.symbol for r in records if isinstance(r, SymbolRecord)}

    def names(self) -> list[str]:
        """Qualified names of invocations in call order."""
        return [self.symbols[i.symbol_id].qualified_name for i in self.in_call_order()]

    def in_call_order(self) -> list[Any]:
        return sorted(self.invocations, key=lambda i: int(i.id.split("-")[1]))

    def by_name(self, name: str) -> list[Any]:
        return [i for i in self.in_call_order() if self.symbols[i.symbol_id].qualified_name == name]


@pytest.fixture
def trace(tmp_path: Path) -> Callable[..., Traced]:
    """Write ``source`` as a module in a temporary project and trace ``entry()``."""

    def run(source: str, entry: str = "main", *args: Any, **kwargs: Any) -> Traced:
        name = f"cf_traced_{next(_counter)}"
        path = tmp_path / f"{name}.py"
        path.write_text(source)
        spec = importlib.util.spec_from_file_location(name, path)
        assert spec and spec.loader
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
        recorder = Recorder("run-test", SourceFilter(tmp_path))
        result, error = None, None
        with recorder:
            try:
                result = getattr(module, entry)(*args, **kwargs)
            except BaseException as exc:
                error = exc
        return Traced(recorder, result, error)

    return run
