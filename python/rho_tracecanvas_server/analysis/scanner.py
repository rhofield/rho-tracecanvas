"""Find the Python source files that make up a workspace (STATIC-01).

The scan never imports or executes project code: it only walks the directory
tree and reads file metadata. Directories that hold environments, build output
or tooling state are skipped, matching what the recorder treats as non-project
code.
"""

from __future__ import annotations

import hashlib
import os
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from pathlib import Path

from rho_tracecanvas_agent.tracing.source_filter import DEFAULT_EXCLUDED_DIR_NAMES

# Generated or vendored modules above this size are not worth indexing.
MAX_SCAN_BYTES = 1024 * 1024


@dataclass(frozen=True)
class ScannedFile:
    path: str  # POSIX path relative to the workspace root
    size: int
    sha256: str


def content_hash(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _skip_dir(name: str, excluded: frozenset[str]) -> bool:
    return name in excluded or (name.startswith(".") and name not in {".", ".."})


def iter_source_files(
    root: Path,
    excluded_dir_names: Iterable[str] = DEFAULT_EXCLUDED_DIR_NAMES,
    max_bytes: int = MAX_SCAN_BYTES,
) -> Iterator[Path]:
    """Yield `.py` files under `root` in a stable (sorted) order. Symlinks are not followed."""
    root = Path(root).resolve()
    excluded = frozenset(excluded_dir_names)
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames[:] = sorted(d for d in dirnames if not _skip_dir(d, excluded))
        for name in sorted(filenames):
            if not name.endswith(".py"):
                continue
            path = Path(dirpath) / name
            try:
                if path.is_symlink() or not path.is_file() or path.stat().st_size > max_bytes:
                    continue
            except OSError:
                continue
            yield path


def scan_workspace(root: Path, **kwargs: object) -> list[ScannedFile]:
    """Every project source file with its size and content hash."""
    root = Path(root).resolve()
    files: list[ScannedFile] = []
    for path in iter_source_files(root, **kwargs):  # type: ignore[arg-type]
        try:
            data = path.read_bytes()
        except OSError:
            continue
        files.append(
            ScannedFile(
                path=path.relative_to(root).as_posix(), size=len(data), sha256=content_hash(data)
            )
        )
    return files
