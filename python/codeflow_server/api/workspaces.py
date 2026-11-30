from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from codeflow_server.workspaces import Workspace, WorkspaceNotFound, WorkspaceRegistry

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
