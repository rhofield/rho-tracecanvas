"""Prototype static index of conditional branches (STATIC-07).

For each function, list its branch points (``if``/``elif``/``else``, ``match``,
``try``, loop ``else``) and the line span of each arm. The UI matches these
spans against the lines a call executed (``linesExecuted`` on its exit event)
to show which arms ran. Older traces without that list fall back to return,
unwind and exception lines, and arms without evidence stay unknown.
"""

from __future__ import annotations

import ast
from dataclasses import dataclass, field
from typing import Literal

from .symbols import SymbolIndex, symbol_id

BranchKind = Literal["if", "match", "try", "for", "while"]
MAX_LABEL_CHARS = 60

_Scope = ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef | ast.Lambda


@dataclass(frozen=True)
class BranchArm:
    label: str
    # None for an implicit arm with no lines of its own (an `if` without `else`).
    start_line: int | None
    end_line: int | None


@dataclass(frozen=True)
class BranchPoint:
    id: str
    symbol_id: str
    kind: BranchKind
    line: int
    arms: list[BranchArm] = field(default_factory=list)


def _label(prefix: str, node: ast.AST | None = None) -> str:
    if node is None:
        return prefix
    text = ast.unparse(node)
    if len(text) > MAX_LABEL_CHARS:
        text = text[: MAX_LABEL_CHARS - 1] + "…"
    return f"{prefix} {text}"


def _span(body: list[ast.stmt]) -> tuple[int, int]:
    return body[0].lineno, max(s.end_lineno or s.lineno for s in body)


def _arm(label: str, body: list[ast.stmt]) -> BranchArm:
    start, end = _span(body)
    return BranchArm(label, start, end)


def _if_arms(node: ast.If) -> list[BranchArm]:
    arms = [_arm(_label("if", node.test), node.body)]
    current = node
    while current.orelse:
        orelse = current.orelse
        # An `elif` is a nested If at the same column; `else: if` is indented further.
        nested = orelse[0] if len(orelse) == 1 and isinstance(orelse[0], ast.If) else None
        if nested is not None and nested.col_offset == node.col_offset:
            arms.append(_arm(_label("elif", nested.test), nested.body))
            current = nested
            continue
        arms.append(_arm("else", orelse))
        break
    else:
        arms.append(BranchArm("(no else)", None, None))
    return arms


def _elif_nodes(node: ast.If) -> set[int]:
    ids: set[int] = set()
    current = node
    while len(current.orelse) == 1 and isinstance(current.orelse[0], ast.If):
        nested = current.orelse[0]
        if nested.col_offset != node.col_offset:
            break
        ids.add(id(nested))
        current = nested
    return ids


def _branch(node: ast.AST) -> tuple[BranchKind, list[BranchArm]] | None:
    if isinstance(node, ast.If):
        return "if", _if_arms(node)
    if isinstance(node, ast.Match):
        return "match", [_arm(_label("case", c.pattern), c.body) for c in node.cases]
    if isinstance(node, ast.Try | ast.TryStar):
        arms = [_arm("try", node.body)]
        for handler in node.handlers:
            arms.append(
                _arm(_label("except", handler.type) if handler.type else "except", handler.body)
            )
        if node.orelse:
            arms.append(_arm("else", node.orelse))
        if node.finalbody:
            arms.append(_arm("finally", node.finalbody))
        return "try", arms
    if isinstance(node, ast.For | ast.AsyncFor | ast.While) and node.orelse:
        kind: BranchKind = "while" if isinstance(node, ast.While) else "for"
        return kind, [_arm(kind, node.body), _arm("else", node.orelse)]
    return None


def _first_line(node: _Scope) -> int:
    return min([node.lineno, *(d.lineno for d in getattr(node, "decorator_list", []))])


class _Collector(ast.NodeVisitor):
    def __init__(self, path: str) -> None:
        self.path = path
        self.points: list[BranchPoint] = []
        self._qualnames: list[str] = []
        self._owners: list[str] = [symbol_id(path, "<module>", 1)]
        self._skip: set[int] = set()

    def _scope(self, node: _Scope) -> None:
        name = getattr(node, "name", "<lambda>")
        prefix = self._qualnames[-1] if self._qualnames else ""
        qualname = f"{prefix}{name}"
        self._owners.append(symbol_id(self.path, qualname, _first_line(node)))
        child = f"{qualname}." if isinstance(node, ast.ClassDef) else f"{qualname}.<locals>."
        self._qualnames.append(child)
        self.generic_visit(node)
        self._qualnames.pop()
        self._owners.pop()

    visit_FunctionDef = visit_AsyncFunctionDef = visit_ClassDef = visit_Lambda = _scope

    def generic_visit(self, node: ast.AST) -> None:
        found = None if id(node) in self._skip else _branch(node)
        if found is not None:
            kind, arms = found
            owner = self._owners[-1]
            line = getattr(node, "lineno", 0)
            self.points.append(BranchPoint(f"{owner}#L{line}", owner, kind, line, arms))
            if isinstance(node, ast.If):
                self._skip |= _elif_nodes(node)
        super().generic_visit(node)


def index_branches(path: str, source: str) -> list[BranchPoint]:
    collector = _Collector(path)
    collector.visit(ast.parse(source, filename=path))
    return collector.points


def branches_for(index: SymbolIndex, root_source: str, symbol: str) -> list[BranchPoint]:
    """Branch points owned directly by ``symbol`` (not by functions nested in it)."""
    target = index.get(symbol)
    if target is None:
        return []
    return [p for p in index_branches(target.file_path, root_source) if p.symbol_id == symbol]
