"""Per-workspace symbol index cache.

A stat-only walk decides whether any file was added, removed or touched since
the index was built; only then is the workspace parsed again.
"""

from __future__ import annotations

import threading
from pathlib import Path

from .scanner import iter_source_files
from .symbols import SymbolIndex, build_index

Fingerprint = tuple[tuple[str, int, int], ...]


def _fingerprint(root: Path) -> Fingerprint:
    entries = []
    for path in iter_source_files(root):
        try:
            stat = path.stat()
        except OSError:
            continue
        entries.append((path.as_posix(), stat.st_mtime_ns, stat.st_size))
    return tuple(entries)


class IndexCache:
    def __init__(self) -> None:
        self._entries: dict[str, tuple[Fingerprint, SymbolIndex]] = {}
        self._lock = threading.Lock()

    def get(self, workspace_id: str, root: Path) -> SymbolIndex:
        root = Path(root).resolve()
        fingerprint = _fingerprint(root)
        with self._lock:
            cached = self._entries.get(workspace_id)
            if cached is not None and cached[0] == fingerprint:
                return cached[1]
        index = build_index(root)
        with self._lock:
            self._entries[workspace_id] = (fingerprint, index)
        return index
