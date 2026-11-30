"""Static call references between symbols (STATIC-06).

Resolution is deliberately basic and never guesses across ambiguity:

- a bare name called inside a module resolves to a definition in an enclosing
  function scope, then the module, then a ``from x import name`` import;
- ``self.name(...)`` / ``cls.name(...)`` resolves to a method of the enclosing
  class (not its bases);
- ``alias.name(...)`` resolves when ``alias`` is an imported workspace module;
- calling a class resolves to the class itself.

Anything else (attributes of values, dynamic dispatch, decorators that replace
functions) is left unresolved. Recorded invocations remain the source of truth
for what actually ran.
"""

from __future__ import annotations

import ast
from dataclasses import dataclass

from codeflow_agent.contracts.models import Symbol

from .symbols import SymbolIndex


@dataclass(frozen=True)
class Reference:
    caller_id: str
    callee_id: str
    file_path: str
    line: int


def module_name(path: str) -> str:
    parts = path.removesuffix(".py").split("/")
    if parts[-1] == "__init__":
        parts = parts[:-1]
    return ".".join(parts)


class _ModuleTable:
    """Maps importable module names to workspace files, trying ``src/`` layouts too."""

    def __init__(self, paths: list[str]) -> None:
        self.files: dict[str, str] = {}
        for path in paths:
            name = module_name(path)
            self.files.setdefault(name, path)
            if name.startswith("src."):
                self.files.setdefault(name.removeprefix("src."), path)

    def resolve(self, name: str, importer: str, level: int) -> str | None:
        if level:
            package = module_name(importer).split(".")
            if not importer.endswith("__init__.py"):
                package = package[:-1]
            package = package[: len(package) - (level - 1)] if level > 1 else package
            name = ".".join([*package, name] if name else package)
        return self.files.get(name)


def _top_level(index: SymbolIndex, path: str) -> dict[str, Symbol]:
    entry = index.files.get(path)
    if entry is None:
        return {}
    return {s.qualified_name: s for s in entry.symbols if "." not in s.qualified_name}


class _Resolver(ast.NodeVisitor):
    def __init__(self, index: SymbolIndex, modules: _ModuleTable, path: str) -> None:
        self.index = index
        self.modules = modules
        self.path = path
        self.symbols = {(s.start_line, s.name): s for s in index.files[path].symbols}
        self.by_qualname = {s.qualified_name: s for s in index.files[path].symbols}
        self.imported_names: dict[str, Symbol] = {}
        self.imported_modules: dict[str, str] = {}
        self.references: list[Reference] = []
        self._stack: list[Symbol] = [self.by_qualname["<module>"]]

    # Imports are collected up front so call order inside the file does not matter.
    def collect_imports(self, tree: ast.Module) -> None:
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    target = self.modules.resolve(alias.name, self.path, 0)
                    if target and alias.asname:
                        self.imported_modules[alias.asname] = target
                    elif target and "." not in alias.name:
                        self.imported_modules[alias.name] = target
            elif isinstance(node, ast.ImportFrom):
                base = self.modules.resolve(node.module or "", self.path, node.level)
                for alias in node.names:
                    local = alias.asname or alias.name
                    submodule = self.modules.resolve(
                        f"{node.module}.{alias.name}" if node.module else alias.name,
                        self.path,
                        node.level,
                    )
                    if submodule:
                        self.imported_modules[local] = submodule
                    elif base and (symbol := _top_level(self.index, base).get(alias.name)):
                        self.imported_names[local] = symbol

    def _scope_symbol(self, node: ast.AST) -> Symbol | None:
        start = min([node.lineno, *(d.lineno for d in getattr(node, "decorator_list", []))])
        return self.symbols.get((start, getattr(node, "name", "<lambda>")))

    def _visit_scope(self, node: ast.AST) -> None:
        symbol = self._scope_symbol(node)
        if symbol is None:
            self.generic_visit(node)
            return
        self._stack.append(symbol)
        self.generic_visit(node)
        self._stack.pop()

    visit_FunctionDef = visit_AsyncFunctionDef = visit_ClassDef = visit_Lambda = _visit_scope

    def _enclosing_class(self) -> Symbol | None:
        for symbol in reversed(self._stack):
            if symbol.kind == "class":
                return symbol
        return None

    def _resolve_name(self, name: str) -> Symbol | None:
        for scope in reversed(self._stack):
            if scope.kind == "module":
                break
            if scope.kind != "class" and (
                found := self.by_qualname.get(f"{scope.qualified_name}.<locals>.{name}")
            ):
                return found
        return self.by_qualname.get(name) or self.imported_names.get(name)

    def _resolve(self, func: ast.expr) -> Symbol | None:
        if isinstance(func, ast.Name):
            return self._resolve_name(func.id)
        if isinstance(func, ast.Attribute) and isinstance(func.value, ast.Name):
            owner = func.value.id
            if owner in {"self", "cls"} and (cls := self._enclosing_class()):
                return self.by_qualname.get(f"{cls.qualified_name}.{func.attr}")
            if owner in self.imported_modules:
                return _top_level(self.index, self.imported_modules[owner]).get(func.attr)
        return None

    def visit_Call(self, node: ast.Call) -> None:
        callee = self._resolve(node.func)
        if callee is not None:
            caller = self._stack[-1]
            self.references.append(Reference(caller.id, callee.id, self.path, node.lineno))
        self.generic_visit(node)


def find_references(index: SymbolIndex, sources: dict[str, str]) -> list[Reference]:
    """Resolved call references for every parsed file in ``sources`` (path → text)."""
    modules = _ModuleTable(list(index.files))
    references: list[Reference] = []
    for path, source in sources.items():
        if path not in index.files:
            continue
        tree = ast.parse(source, filename=path)
        resolver = _Resolver(index, modules, path)
        resolver.collect_imports(tree)
        resolver.visit(tree)
        references.extend(resolver.references)
    return references
