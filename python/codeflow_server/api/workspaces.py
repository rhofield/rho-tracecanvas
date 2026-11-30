from pathlib import Path

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel

from codeflow_agent.contracts.models import Contract, Symbol
from codeflow_server.analysis.branches import branches_for
from codeflow_server.analysis.scanner import scan_workspace
from codeflow_server.analysis.symbols import SymbolIndex
from codeflow_server.workspaces import (
    SourceFile,
    SourceUnavailable,
    Workspace,
    WorkspaceNotFound,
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
