from pathlib import Path

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel

from rho_tracecanvas_agent.contracts.models import Contract, Symbol
from rho_tracecanvas_agent.discovery import (
    DiscoveryError,
    InterpreterNotReady,
    check_interpreter,
    discover_tests,
)
from rho_tracecanvas_server.analysis.branches import branches_for
from rho_tracecanvas_server.analysis.scanner import scan_workspace
from rho_tracecanvas_server.analysis.symbols import SymbolIndex
from rho_tracecanvas_server.workspaces import (
    SourceFile,
    SourceUnavailable,
    Workspace,
    WorkspaceNotFound,
    WorkspaceNotTrusted,
    WorkspaceRegistry,
    read_source,
)

router = APIRouter(prefix="/workspaces", tags=["workspaces"])


class OpenWorkspaceRequest(BaseModel):
    path: str


def _registry(request: Request) -> WorkspaceRegistry:
    return request.app.state.workspaces


@router.get("")
def list_workspaces(request: Request) -> list[Workspace]:
    return _registry(request).list()


@router.post("", status_code=201)
def open_workspace(body: OpenWorkspaceRequest, request: Request) -> Workspace:
    try:
        return _registry(request).open(body.path)
    except NotADirectoryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/{workspace_id}")
def get_workspace(workspace_id: str, request: Request) -> Workspace:
    try:
        return _registry(request).get(workspace_id)
    except WorkspaceNotFound:
        raise HTTPException(status_code=404, detail="Workspace not found") from None


@router.post("/{workspace_id}/trust")
def trust_workspace(workspace_id: str, request: Request) -> Workspace:
    """Allow TraceCanvas to run this workspace's code (test collection and recording)."""
    try:
        return _registry(request).trust(workspace_id)
    except WorkspaceNotFound:
        raise HTTPException(status_code=404, detail="Workspace not found") from None


def trusted_workspace(workspace_id: str, request: Request) -> Workspace:
    try:
        return _registry(request).get_trusted(workspace_id)
    except WorkspaceNotFound:
        raise HTTPException(status_code=404, detail="Workspace not found") from None
    except WorkspaceNotTrusted:
        raise HTTPException(
            status_code=403, detail="Trust this workspace before running its code"
        ) from None


def ready_interpreter(workspace: Workspace, request: Request) -> None:
    """422 with install advice when the project's Python cannot load the agent."""
    ready: set[str] = request.app.state.ready_interpreters
    if workspace.python in ready:
        return
    try:
        check_interpreter(workspace.python)
    except InterpreterNotReady as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    ready.add(workspace.python)


class TestEntry(Contract):
    node_id: str
    name: str
    file_path: str
    line: int | None
    markers: list[str]


class TestListing(Contract):
    tests: list[TestEntry]


@router.get("/{workspace_id}/tests")
def list_tests(workspace_id: str, request: Request, refresh: bool = False) -> TestListing:
    """Collect the workspace's pytest tests. Collection imports test modules, so it needs trust."""
    workspace = trusted_workspace(workspace_id, request)
    cache: dict[str, TestListing] = request.app.state.test_listings
    if refresh or workspace.id not in cache:
        ready_interpreter(workspace, request)
        try:
            found = discover_tests(Path(workspace.root), python=workspace.python)
        except DiscoveryError as exc:
            tail = "\n".join(exc.output.strip().splitlines()[-30:])
            raise HTTPException(status_code=422, detail=f"{exc}\n{tail}".strip()) from None
        cache[workspace.id] = TestListing(
            tests=[
                TestEntry(
                    node_id=t.node_id,
                    name=t.name,
                    file_path=t.file_path,
                    line=t.line,
                    markers=list(t.markers),
                )
                for t in found
            ]
        )
    return cache[workspace.id]


@router.get("/{workspace_id}/source")
def get_source(workspace_id: str, request: Request, path: str = Query(...)) -> SourceFile:
    """Current contents of a source file, for the inspector's code viewer."""
    try:
        return read_source(_registry(request).get(workspace_id), path)
    except WorkspaceNotFound:
        raise HTTPException(status_code=404, detail="Workspace not found") from None
    except SourceUnavailable as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from None


class SourceFileEntry(BaseModel):
    path: str
    size: int
    sha256: str


@router.get("/{workspace_id}/files")
def list_source_files(workspace_id: str, request: Request) -> list[SourceFileEntry]:
    """Project Python files found by a static scan; no project code is executed."""
    try:
        workspace = _registry(request).get(workspace_id)
    except WorkspaceNotFound:
        raise HTTPException(status_code=404, detail="Workspace not found") from None
    return [SourceFileEntry(**vars(f)) for f in scan_workspace(Path(workspace.root))]


class ParseFailureEntry(BaseModel):
    path: str
    message: str
    line: int | None = None


class SymbolListing(BaseModel):
    symbols: list[Symbol]
    failures: list[ParseFailureEntry]


def _symbol_index(workspace_id: str, request: Request) -> SymbolIndex:
    try:
        workspace = _registry(request).get(workspace_id)
    except WorkspaceNotFound:
        raise HTTPException(status_code=404, detail="Workspace not found") from None
    return request.app.state.symbol_indexes.get(workspace.id, Path(workspace.root))


@router.get("/{workspace_id}/symbols")
def list_symbols(workspace_id: str, request: Request) -> SymbolListing:
    """Definitions found by parsing project source; cached until a file changes."""
    index = _symbol_index(workspace_id, request)
    return SymbolListing(
        symbols=list(index.symbols()),
        failures=[ParseFailureEntry(**vars(f)) for f in index.failures],
    )


class SymbolReference(Contract):
    symbol: Symbol
    file_path: str
    line: int


class SymbolNavigation(Contract):
    symbol: Symbol
    callers: list[SymbolReference]
    callees: list[SymbolReference]


@router.get("/{workspace_id}/navigation")
def navigate_symbol(
    workspace_id: str, request: Request, symbol: str = Query(...)
) -> SymbolNavigation:
    """Statically resolved callers of, and calls made by, one symbol."""
    index = _symbol_index(workspace_id, request)
    target = index.get(symbol)
    if target is None:
        raise HTTPException(status_code=404, detail="Symbol not found in the current source")

    def refs(references, end):  # type: ignore[no-untyped-def]
        out = []
        for ref in references:
            other = index.get(getattr(ref, end))
            if other is not None:
                out.append(SymbolReference(symbol=other, file_path=ref.file_path, line=ref.line))
        return out

    return SymbolNavigation(
        symbol=target,
        callers=refs(index.callers_of(symbol), "caller_id"),
        callees=refs(index.callees_of(symbol), "callee_id"),
    )


class BranchArmEntry(Contract):
    label: str
    start_line: int | None
    end_line: int | None


class BranchPointEntry(Contract):
    id: str
    symbol_id: str
    kind: str
    line: int
    arms: list[BranchArmEntry]


@router.get("/{workspace_id}/branches")
def list_branches(
    workspace_id: str, request: Request, symbol: str = Query(...)
) -> list[BranchPointEntry]:
    """Prototype: conditional branch points inside one symbol, from its current source."""
    index = _symbol_index(workspace_id, request)
    target = index.get(symbol)
    if target is None:
        raise HTTPException(status_code=404, detail="Symbol not found in the current source")
    try:
        source = read_source(_registry(request).get(workspace_id), target.file_path).content
        points = branches_for(index, source, symbol)
    except (SourceUnavailable, SyntaxError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from None
    return [
        BranchPointEntry(
            id=p.id,
            symbol_id=p.symbol_id,
            kind=p.kind,
            line=p.line,
            arms=[BranchArmEntry(**vars(a)) for a in p.arms],
        )
        for p in points
    ]


class ModuleEntry(Contract):
    path: str
    module_id: str
    symbol_count: int


class ModuleImportEntry(Contract):
    source_path: str
    target_path: str
    line: int


class ImportGraph(Contract):
    modules: list[ModuleEntry]
    imports: list[ModuleImportEntry]


@router.get("/{workspace_id}/imports")
def import_graph(workspace_id: str, request: Request) -> ImportGraph:
    """Project files and the imports between them, from parsed source."""
    index = _symbol_index(workspace_id, request)
    modules = []
    for path, entry in sorted(index.files.items()):
        module = next((s for s in entry.symbols if s.kind == "module"), None)
        if module is None:
            continue
        count = sum(1 for s in entry.symbols if s.kind != "module")
        modules.append(ModuleEntry(path=path, module_id=module.id, symbol_count=count))
    return ImportGraph(
        modules=modules,
        imports=[ModuleImportEntry(**vars(i)) for i in index.imports],
    )


class StaticCall(Contract):
    caller_id: str
    callee_id: str
    count: int
    lines: list[int]
    provenance: str = "statically_inferred"


@router.get("/{workspace_id}/calls")
def call_graph(workspace_id: str, request: Request) -> list[StaticCall]:
    """Statically resolved calls between project symbols; unresolved calls are left out."""
    index = _symbol_index(workspace_id, request)
    lines: dict[tuple[str, str], list[int]] = {}
    for ref in index.references:
        lines.setdefault((ref.caller_id, ref.callee_id), []).append(ref.line)
    return [
        StaticCall(caller_id=caller, callee_id=callee, count=len(at), lines=at)
        for (caller, callee), at in lines.items()
    ]
