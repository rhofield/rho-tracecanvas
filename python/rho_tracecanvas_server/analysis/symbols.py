"""AST symbol index for a workspace (STATIC-02).

Symbols are built from parsed source, never by importing it. Ids and
qualified names follow the same scheme the recorder uses
(``py:<path>::<qualname>``) so recorded invocations can be matched to the
static definition directly.
"""

from __future__ import annotations

import ast
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING

from rho_tracecanvas_agent.contracts.models import Symbol, SymbolKind
from rho_tracecanvas_agent.tracing.recorder import WORKING_TREE_REVISION

if TYPE_CHECKING:
    from .references import ModuleImport, Reference

from .scanner import ScannedFile, content_hash, iter_source_files
from .signatures import docstring, signature

_FunctionNode = ast.FunctionDef | ast.AsyncFunctionDef
_ScopeNode = _FunctionNode | ast.ClassDef | ast.Lambda


def symbol_id(path: str, qualname: str, first_line: int) -> str:
    """The recorder's id for a code object (see ``Recorder._symbol_id``)."""
    base = f"py:{path}::{qualname}"
    return f"{base}@{first_line}" if "<" in qualname else base


@dataclass(frozen=True)
class ParseFailure:
    path: str
    message: str
    line: int | None = None


@dataclass
class FileSymbols:
    file: ScannedFile
    symbols: list[Symbol]


@dataclass
class SymbolIndex:
    files: dict[str, FileSymbols] = field(default_factory=dict)
    failures: list[ParseFailure] = field(default_factory=list)
    references: list[Reference] = field(default_factory=list)
    imports: list[ModuleImport] = field(default_factory=list)
    _by_id: dict[str, Symbol] = field(default_factory=dict, repr=False)

    def add(self, entry: FileSymbols) -> None:
        self.files[entry.file.path] = entry
        for symbol in entry.symbols:
            self._by_id[symbol.id] = symbol

    def get(self, symbol_id: str) -> Symbol | None:
        return self._by_id.get(symbol_id)

    def callers_of(self, symbol_id: str) -> list[Reference]:
        return [r for r in self.references if r.callee_id == symbol_id]

    def callees_of(self, symbol_id: str) -> list[Reference]:
        return [r for r in self.references if r.caller_id == symbol_id]

    def symbols(self) -> Iterable[Symbol]:
        return self._by_id.values()

    def innermost_at(self, path: str, line: int) -> Symbol | None:
        """The narrowest non-module symbol in ``path`` whose span contains ``line``."""
        entry = self.files.get(path)
        if entry is None:
            return None
        best: Symbol | None = None
        for symbol in entry.symbols:
            if symbol.kind == "module" or not symbol.start_line <= line <= symbol.end_line:
                continue
            if (
                best is None
                or symbol.end_line - symbol.start_line <= best.end_line - best.start_line
            ):
                best = symbol
        return best


def _first_line(node: _ScopeNode) -> int:
    # Like code.co_firstlineno, a decorated definition starts at its first decorator.
    decorators = getattr(node, "decorator_list", [])
    return min([node.lineno, *(d.lineno for d in decorators)])


class _Collector(ast.NodeVisitor):
    def __init__(self, path: str, revision_id: str) -> None:
        self.path = path
        self.revision_id = revision_id
        self.symbols: list[Symbol] = []
        # (qualname prefix, enclosing symbol id, enclosing node is a class)
        self._scopes: list[tuple[str, str, bool]] = []

    def module(self, tree: ast.Module, source: str) -> None:
        line_count = max(1, source.count("\n") + (0 if source.endswith("\n") else 1))
        module_id = symbol_id(self.path, "<module>", 1)
        self.symbols.append(
            self._make(module_id, "<module>", "<module>", "module", 1, line_count, tree, None)
        )
        self._scopes.append(("", module_id, False))
        self.generic_visit(tree)

    def _make(
        self,
        sid: str,
        name: str,
        qualname: str,
        kind: SymbolKind,
        start: int,
        end: int,
        node: ast.AST,
        parent: str | None,
    ) -> Symbol:
        return Symbol(
            id=sid,
            revision_id=self.revision_id,
            language="python",
            name=name,
            qualified_name=qualname,
            kind=kind,
            file_path=self.path,
            start_line=start,
            end_line=end,
            parent_symbol_id=parent,
            **self.details(node),
        )

    def details(self, node: ast.AST) -> dict[str, str | None]:
        return {"signature": signature(node), "docstring": docstring(node)}

    def _visit_scope(self, node: _ScopeNode, name: str, kind: SymbolKind) -> None:
        prefix, parent_id, parent_is_class = self._scopes[-1]
        qualname = f"{prefix}{name}"
        start = _first_line(node)
        sid = symbol_id(self.path, qualname, start)
        if kind == "function" and parent_is_class and _takes_arguments(node):
            kind = "method"
        end = node.end_lineno or node.lineno
        self.symbols.append(self._make(sid, name, qualname, kind, start, end, node, parent_id))
        is_class = isinstance(node, ast.ClassDef)
        self._scopes.append(
            (f"{qualname}." if is_class else f"{qualname}.<locals>.", sid, is_class)
        )
        self.generic_visit(node)
        self._scopes.pop()

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
        self._visit_scope(node, node.name, "function")

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:
        self._visit_scope(node, node.name, "function")

    def visit_ClassDef(self, node: ast.ClassDef) -> None:
        self._visit_scope(node, node.name, "class")

    def visit_Lambda(self, node: ast.Lambda) -> None:
        self._visit_scope(node, "<lambda>", "function")


def _takes_arguments(node: _ScopeNode) -> bool:
    args = getattr(node, "args", None)
    return bool(args and (args.posonlyargs or args.args))


def index_source(path: str, source: str, revision_id: str = WORKING_TREE_REVISION) -> list[Symbol]:
    """Symbols defined in one file. Raises ``SyntaxError`` for unparsable source."""
    tree = ast.parse(source, filename=path)
    collector = _Collector(path, revision_id)
    collector.module(tree, source)
    return collector.symbols


def build_index(root: Path, revision_id: str = WORKING_TREE_REVISION) -> SymbolIndex:
    """Parse every project file under ``root``. Files that fail to parse are reported, not fatal."""
    from .references import find_imports, find_references

    root = Path(root).resolve()
    index = SymbolIndex()
    sources: dict[str, str] = {}
    for file_path in iter_source_files(root):
        rel = file_path.relative_to(root).as_posix()
        try:
            data = file_path.read_bytes()
            source = data.decode("utf-8")
            symbols = index_source(rel, source, revision_id)
        except SyntaxError as exc:
            index.failures.append(ParseFailure(rel, exc.msg, exc.lineno))
            continue
        except (OSError, UnicodeDecodeError, ValueError) as exc:
            index.failures.append(ParseFailure(rel, str(exc)))
            continue
        scanned = ScannedFile(path=rel, size=len(data), sha256=content_hash(data))
        index.add(FileSymbols(file=scanned, symbols=symbols))
        sources[rel] = source
    index.references = find_references(index, sources)
    index.imports = find_imports(index, sources)
    return index
