"""In-memory registry of open workspaces.

A workspace lives for the lifetime of the server process. Running a
workspace's tests (including collecting them) executes its code, so that
needs the user to trust the workspace first.
"""

from __future__ import annotations

import hashlib
import os
import sys
from pathlib import Path

from pydantic import BaseModel


class Workspace(BaseModel):
    id: str
    name: str
    root: str
    python: str
    trusted: bool = False


_VENV_DIRS = (".venv", "venv", "env")


def project_python(root: Path) -> str:
    """The project's own interpreter when it has a local virtualenv, else TraceCanvas's."""
    override = os.environ.get("RHO_TRACECANVAS_PYTHON")
    if override:
        return override
    for name in _VENV_DIRS:
        for candidate in (root / name / "bin" / "python", root / name / "Scripts" / "python.exe"):
            if candidate.is_file():
                return str(candidate)
    return sys.executable


class WorkspaceNotTrusted(PermissionError):
    pass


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

    def open(self, path: str | Path, trusted: bool = False) -> Workspace:
        root = Path(path).expanduser().resolve()
        if not root.is_dir():
            raise NotADirectoryError(f"Not a directory: {root}")
        # Stable id so reopening the same folder returns the same workspace.
        workspace_id = hashlib.sha256(str(root).encode()).hexdigest()[:12]
        previous = self._workspaces.get(workspace_id)
        workspace = Workspace(
            id=workspace_id,
            name=root.name,
            root=str(root),
            python=project_python(root),
            trusted=trusted or (previous is not None and previous.trusted),
        )
        self._workspaces[workspace_id] = workspace
        return workspace

    def trust(self, workspace_id: str) -> Workspace:
        workspace = self.get(workspace_id).model_copy(update={"trusted": True})
        self._workspaces[workspace_id] = workspace
        return workspace

    def get_trusted(self, workspace_id: str) -> Workspace:
        workspace = self.get(workspace_id)
        if not workspace.trusted:
            raise WorkspaceNotTrusted(workspace_id)
        return workspace

    def get(self, workspace_id: str) -> Workspace:
        try:
            return self._workspaces[workspace_id]
        except KeyError:
            raise WorkspaceNotFound(workspace_id) from None

    def list(self) -> list[Workspace]:
        return list(self._workspaces.values())
