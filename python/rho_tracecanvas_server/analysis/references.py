"""Static call references between symbols (STATIC-06).

Resolution is deliberately basic and never guesses across ambiguity:

- a bare name called inside a module resolves to a definition in an enclosing
  function scope, then the module, then a ``from x import name`` import;
- ``self.name(...)`` / ``cls.name(...)`` resolves to a method of the enclosing
  class or, failing that, of its workspace base classes; ``super().name(...)``
  starts the lookup at the bases;
- ``x.name(...)`` resolves when ``x`` has a known class: a parameter annotated
  with a workspace class, or a local assigned ``x = SomeClass(...)``;
- ``SomeClass.name(...)`` resolves to that class's method;
- ``alias.name(...)`` resolves when ``alias`` is an imported workspace module;
- calling a class resolves to the class itself.

A call through ``self`` resolves to the definition the class itself would use;
subclasses that override it are not listed, because which one runs depends on
the object at runtime. Anything else (attributes of attributes, ``Optional[...]``
annotations, decorators that replace functions) is left unresolved. Recorded
invocations remain the source of truth for what actually ran.
"""

from __future__ import annotations

import ast
from dataclasses import dataclass

from rho_tracecanvas_agent.contracts.models import Symbol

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
    """Maps importable module names to workspace files.

    A file is importable by its path from the workspace root, from ``src/``,
    and from its package's source root: the nearest folder above it with no
    ``__init__.py``. So ``python/pkg/app.py``, inside package ``pkg``, is also
    ``pkg.app``. Loose modules outside any package only get their path name,
    so ``scripts/json.py`` never shadows ``import json``. When two files claim
    the same source-root name, the name is left to neither.
    """

    def __init__(self, paths: list[str]) -> None:
        self.files: dict[str, str] = {}
        for path in paths:
            name = module_name(path)
            self.files.setdefault(name, path)
            if name.startswith("src."):
                self.files.setdefault(name.removeprefix("src."), path)
        packages = {p.rsplit("/", 1)[0] for p in paths if p.endswith("/__init__.py")}
        rooted: dict[str, str | None] = {}
        for path in paths:
            parts = path.split("/")
            folders = parts[:-1]
            # Climb while the folder is a package; what's left above is the source root.
            depth = len(folders)
            while depth > 0 and "/".join(folders[:depth]) in packages:
                depth -= 1
            if depth == 0 or depth == len(folders):
                continue  # Already importable from the root, or not inside a package.
            name = module_name("/".join(parts[depth:]))
            rooted[name] = None if name in rooted and rooted[name] != path else path
        for name, path in rooted.items():
            if path is not None:
                self.files.setdefault(name, path)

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
    def __init__(
        self, index: SymbolIndex, modules: _ModuleTable, path: str, methods: _Methods
    ) -> None:
        self.index = index
        self.methods = methods
        self.modules = modules
        self.path = path
        self.symbols = {(s.start_line, s.name): s for s in index.files[path].symbols}
        self.by_qualname = {s.qualified_name: s for s in index.files[path].symbols}
        self.imported_names: dict[str, Symbol] = {}
        self.imported_modules: dict[str, str] = {}
        self.references: list[Reference] = []
        self._stack: list[Symbol] = [self.by_qualname["<module>"]]
        # Per scope: local names whose class is known from an annotation or `x = Cls()`.
        self._types: list[dict[str, Symbol]] = [{}]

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
        self._types.append(self._parameter_types(node))
        self.generic_visit(node)
        self._types.pop()
        self._stack.pop()

    visit_FunctionDef = visit_AsyncFunctionDef = visit_ClassDef = visit_Lambda = _visit_scope

    # -- classes and receivers -------------------------------------------------

    def class_bases(self, tree: ast.Module) -> dict[str, list[str]]:
        """Class id -> ids of its workspace base classes, in declaration order."""
        bases: dict[str, list[str]] = {}
        for node in ast.walk(tree):
            if isinstance(node, ast.ClassDef) and (cls := self._scope_symbol(node)):
                resolved = [self._resolve_class(b) for b in node.bases]
                bases[cls.id] = [b.id for b in resolved if b is not None]
        return bases

    def _resolve_class(self, expr: ast.expr | None) -> Symbol | None:
        if isinstance(expr, ast.Constant) and isinstance(expr.value, str):
            try:  # string annotation: "Cart"
                expr = ast.parse(expr.value, mode="eval").body
            except SyntaxError:
                return None
        if isinstance(expr, ast.Subscript):  # Optional[Cart], type[Cart]: too ambiguous
            return None
        found = self._resolve(expr) if isinstance(expr, ast.Name | ast.Attribute) else None
        return found if found is not None and found.kind == "class" else None

    def _parameter_types(self, node: ast.AST) -> dict[str, Symbol]:
        args = getattr(node, "args", None)
        if not isinstance(args, ast.arguments):
            return {}
        params = [*args.posonlyargs, *args.args, *args.kwonlyargs]
        return {
            a.arg: cls for a in params if (cls := self._resolve_class(a.annotation)) is not None
        }

    def _assign_type(self, targets: list[ast.expr], value: ast.expr | None) -> None:
        if not isinstance(value, ast.Call):
            return
        cls = self._resolve_class(value.func)
        for target in targets:
            if isinstance(target, ast.Name):
                if cls is None:
                    self._types[-1].pop(target.id, None)  # rebound to something unknown
                else:
                    self._types[-1][target.id] = cls

    def visit_Assign(self, node: ast.Assign) -> None:
        self.generic_visit(node)
        self._assign_type(node.targets, node.value)

    def visit_AnnAssign(self, node: ast.AnnAssign) -> None:
        self.generic_visit(node)
        if isinstance(node.target, ast.Name) and (cls := self._resolve_class(node.annotation)):
            self._types[-1][node.target.id] = cls
        else:
            self._assign_type([node.target], node.value)

    def _receiver_class(self, name: str) -> Symbol | None:
        for types in reversed(self._types):
            if name in types:
                return types[name]
        return None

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
        if not isinstance(func, ast.Attribute):
            return None
        value = func.value
        if isinstance(value, ast.Name):
            owner = value.id
            if owner in {"self", "cls"} and (cls := self._enclosing_class()):
                return self.methods.find(cls.id, func.attr)
            if (typed := self._receiver_class(owner)) is not None:
                return self.methods.find(typed.id, func.attr)
            if owner in self.imported_modules:
                return _top_level(self.index, self.imported_modules[owner]).get(func.attr)
            if (cls := self._resolve_name(owner)) is not None and cls.kind == "class":
                return self.methods.find(cls.id, func.attr)  # Class.method(...)
        # super().method(): the first base class that defines it.
        if (
            isinstance(value, ast.Call)
            and isinstance(value.func, ast.Name)
            and value.func.id == "super"
            and (cls := self._enclosing_class())
        ):
            return self.methods.find(cls.id, func.attr, skip_self=True)
        return None

    def visit_Call(self, node: ast.Call) -> None:
        callee = self._resolve(node.func)
        if callee is not None:
            caller = self._stack[-1]
            self.references.append(Reference(caller.id, callee.id, self.path, node.lineno))
        self.generic_visit(node)


class _Methods:
    """Method lookup through workspace base classes (depth-first, like a simple MRO)."""

    def __init__(self, index: SymbolIndex) -> None:
        self.index = index
        self.bases: dict[str, list[str]] = {}
        self._by_qualname = {
            (s.file_path, s.qualified_name): s for s in index.symbols() if s.kind != "module"
        }

    def find(self, class_id: str, name: str, skip_self: bool = False) -> Symbol | None:
        seen: set[str] = set()
        pending = list(self.bases.get(class_id, [])) if skip_self else [class_id]
        while pending:
            current = pending.pop(0)
            if current in seen:
                continue
            seen.add(current)
            cls = self.index.get(current)
            if cls is None:
                continue
            found = self._by_qualname.get((cls.file_path, f"{cls.qualified_name}.{name}"))
            if found is not None:
                return found
            pending[0:0] = self.bases.get(current, [])
        return None


@dataclass(frozen=True)
class ModuleImport:
    """One workspace file importing another (first import statement wins the line)."""

    source_path: str
    target_path: str
    line: int


def find_imports(index: SymbolIndex, sources: dict[str, str]) -> list[ModuleImport]:
    """Import edges between workspace files; third-party and stdlib imports are left out.

    ``from pkg import name`` points at ``pkg/name.py`` when that is a module,
    else at ``pkg/__init__.py``. Self-imports and duplicates are dropped.
    """
    modules = _ModuleTable(list(index.files))
    edges: dict[tuple[str, str], ModuleImport] = {}

    def add(path: str, target: str | None, line: int) -> None:
        if target and target != path and (path, target) not in edges:
            edges[(path, target)] = ModuleImport(path, target, line)

    for path, source in sources.items():
        if path not in index.files:
            continue
        for node in ast.walk(ast.parse(source, filename=path)):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    add(path, modules.resolve(alias.name, path, 0), node.lineno)
            elif isinstance(node, ast.ImportFrom):
                base = modules.resolve(node.module or "", path, node.level)
                for alias in node.names:
                    name = f"{node.module}.{alias.name}" if node.module else alias.name
                    add(path, modules.resolve(name, path, node.level) or base, node.lineno)
    return sorted(edges.values(), key=lambda e: (e.source_path, e.line, e.target_path))


def find_references(index: SymbolIndex, sources: dict[str, str]) -> list[Reference]:
    """Resolved call references for every parsed file in ``sources`` (path → text)."""
    modules = _ModuleTable(list(index.files))
    methods = _Methods(index)
    resolvers: list[tuple[_Resolver, ast.Module]] = []
    for path, source in sources.items():
        if path not in index.files:
            continue
        tree = ast.parse(source, filename=path)
        resolver = _Resolver(index, modules, path, methods)
        resolver.collect_imports(tree)
        methods.bases.update(resolver.class_bases(tree))
        resolvers.append((resolver, tree))
    # Calls are resolved once every file's class bases are known.
    references: list[Reference] = []
    for resolver, tree in resolvers:
        resolver.visit(tree)
        references.extend(resolver.references)
    return references
