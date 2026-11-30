from pathlib import Path

from rho_tracecanvas_server.analysis.scanner import content_hash, scan_workspace


def _write(root: Path, rel: str, text: str = "x = 1\n") -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)


def test_scans_python_files_in_stable_order(tmp_path: Path) -> None:
    _write(tmp_path, "pkg/b.py")
    _write(tmp_path, "pkg/a.py", "y = 2\n")
    _write(tmp_path, "main.py")
    _write(tmp_path, "README.md", "# no")

    files = scan_workspace(tmp_path)

    assert [f.path for f in files] == ["main.py", "pkg/a.py", "pkg/b.py"]
    assert files[1].sha256 == content_hash(b"y = 2\n")
    assert files[1].size == 6


def test_skips_environments_build_output_and_hidden_dirs(tmp_path: Path) -> None:
    for rel in [
        ".venv/lib/x.py",
        "venv/x.py",
        "node_modules/x.py",
        "build/x.py",
        "pkg/__pycache__/x.py",
        ".git/hooks/x.py",
        ".hidden/x.py",
    ]:
        _write(tmp_path, rel)
    _write(tmp_path, "pkg/real.py")

    assert [f.path for f in scan_workspace(tmp_path)] == ["pkg/real.py"]


def test_skips_oversized_files_and_symlinks(tmp_path: Path) -> None:
    _write(tmp_path, "big.py", "#" * 50)
    _write(tmp_path, "small.py")
    (tmp_path / "link.py").symlink_to(tmp_path / "small.py")

    assert [f.path for f in scan_workspace(tmp_path, max_bytes=20)] == ["small.py"]
