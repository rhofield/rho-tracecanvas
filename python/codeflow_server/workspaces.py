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


class SourceUnavailable(LookupError):
    pass


class SourceFile(BaseModel):
    path: str
    content: str


# Larger files are almost never hand-written source and would stall the viewer.
MAX_SOURCE_BYTES = 2 * 1024 * 1024


def read_source(workspace: Workspace, relative_path: str) -> SourceFile:
    """Read a text file inside the workspace; paths that escape the root are refused."""
    root = Path(workspace.root)
    candidate = Path(relative_path)
    if candidate.is_absolute() or not relative_path:
        raise SourceUnavailable("Source paths must be relative to the workspace root")
    target = (root / candidate).resolve()
    if not target.is_relative_to(root) or not target.is_file():
        raise SourceUnavailable(f"No source file at {relative_path}")
    if target.stat().st_size > MAX_SOURCE_BYTES:
        raise SourceUnavailable(f"{relative_path} is too large to display")
    content = target.read_bytes().decode("utf-8", errors="replace")
    return SourceFile(path=target.relative_to(root).as_posix(), content=content)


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
