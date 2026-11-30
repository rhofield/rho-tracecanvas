from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel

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
