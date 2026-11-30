"""In-memory registry of open workspaces.

Persistence (SQLite) arrives with the storage layer; for now a workspace
lives for the lifetime of the server process.
"""

from __future__ import annotations

import hashlib
from pathlib import Path

from pydantic import BaseModel


class Workspace(BaseModel):
    id: str
    name: str
    root: str


class WorkspaceNotFound(LookupError):
    pass


class WorkspaceRegistry:
    def __init__(self) -> None:
        self._workspaces: dict[str, Workspace] = {}

    def open(self, path: str | Path) -> Workspace:
        root = Path(path).expanduser().resolve()
        if not root.is_dir():
            raise NotADirectoryError(f"Not a directory: {root}")
        # Stable id so reopening the same folder returns the same workspace.
        workspace_id = hashlib.sha256(str(root).encode()).hexdigest()[:12]
        workspace = Workspace(id=workspace_id, name=root.name, root=str(root))
        self._workspaces[workspace_id] = workspace
        return workspace

    def get(self, workspace_id: str) -> Workspace:
        try:
            return self._workspaces[workspace_id]
        except KeyError:
            raise WorkspaceNotFound(workspace_id) from None

    def list(self) -> list[Workspace]:
        return list(self._workspaces.values())
