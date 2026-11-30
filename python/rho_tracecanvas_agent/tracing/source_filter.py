"""Decide which source files belong to the project being traced (TRACE-03).

Only project code is recorded. The standard library, virtual environments,
installed packages and TraceCanvas itself are excluded by default.
"""

from __future__ import annotations

import sysconfig
from collections.abc import Iterable
from pathlib import Path

import rho_tracecanvas_agent

DEFAULT_EXCLUDED_DIR_NAMES = frozenset(
    {
        ".venv",
        "venv",
        "env",
        ".env",
        ".tox",
        ".nox",
        "site-packages",
        "dist-packages",
        "__pycache__",
        "node_modules",
        ".git",
        "build",
        "dist",
    }
)


def _environment_dirs() -> list[Path]:
    paths = sysconfig.get_paths()
    dirs = {paths[key] for key in ("stdlib", "platstdlib", "purelib", "platlib") if key in paths}
    return [Path(d).resolve() for d in dirs]


def _is_relative_to(path: Path, roots: Iterable[Path]) -> bool:
    return any(path.is_relative_to(root) for root in roots)


class SourceFilter:
    """Answers "should code in this file be traced?". Results are cached per filename."""

    def __init__(
        self,
        project_root: Path,
        extra_roots: Iterable[Path] = (),
        excluded_dir_names: Iterable[str] = DEFAULT_EXCLUDED_DIR_NAMES,
        excluded_paths: Iterable[Path] = (),
    ) -> None:
        self.roots = [Path(project_root).resolve(), *(Path(r).resolve() for r in extra_roots)]
        self.excluded_dir_names = frozenset(excluded_dir_names)
        self.excluded_paths = [
            *_environment_dirs(),
            Path(rho_tracecanvas_agent.__file__).resolve().parent,
            *(Path(p).resolve() for p in excluded_paths),
        ]
        self._cache: dict[str, bool] = {}

    def includes(self, filename: str) -> bool:
        cached = self._cache.get(filename)
        if cached is None:
            cached = self._cache[filename] = self._decide(filename)
        return cached

    def relative_path(self, filename: str) -> str:
        """Path relative to the root that contains it, POSIX style."""
        path = Path(filename).resolve()
        for root in self.roots:
            if path.is_relative_to(root):
                return path.relative_to(root).as_posix()
        return path.as_posix()

    def _decide(self, filename: str) -> bool:
        # Synthetic code objects: "<string>", "<frozen importlib._bootstrap>", ...
        if not filename or filename.startswith("<"):
            return False
        path = Path(filename).resolve()
        if path.suffix != ".py":
            return False
        root = next((r for r in self.roots if path.is_relative_to(r)), None)
        if root is None:
            return False
        if _is_relative_to(path, (p for p in self.excluded_paths if not root.is_relative_to(p))):
            return False
        return not any(part in self.excluded_dir_names for part in path.relative_to(root).parts)
