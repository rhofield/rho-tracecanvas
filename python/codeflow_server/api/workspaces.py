from pathlib import Path

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel

from codeflow_agent.contracts.models import Symbol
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
