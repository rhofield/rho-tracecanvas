"""Codeflow command-line interface.

codeflow open [PATH] [--trust] [--host HOST] [--port PORT] [--no-browser]
"""

from __future__ import annotations

import argparse
import sys
import threading
import webbrowser
from collections.abc import Sequence

from codeflow_server import __version__
from codeflow_server.app import create_app, web_dist_dir
from codeflow_server.services.runs import DEFAULT_TIMEOUT_S
from codeflow_server.workspaces import WorkspaceRegistry

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 7420


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="codeflow", description="Visual codebase explorer.")
    parser.add_argument("--version", action="version", version=f"codeflow {__version__}")
    sub = parser.add_subparsers(dest="command", required=True)

    open_cmd = sub.add_parser("open", help="Open a repository in the Codeflow UI.")
    open_cmd.add_argument("path", nargs="?", default=".", help="Repository folder (default: .)")
    open_cmd.add_argument(
        "--trust", action="store_true", help="Trust the folder: allow running its tests."
    )
    open_cmd.add_argument(
        "--run-timeout",
        type=float,
        default=DEFAULT_TIMEOUT_S,
        metavar="SECONDS",
        help=f"Stop a recording after this long (default: {DEFAULT_TIMEOUT_S:g}).",
    )
    open_cmd.add_argument("--host", default=DEFAULT_HOST)
    open_cmd.add_argument("--port", type=int, default=DEFAULT_PORT)
    open_cmd.add_argument("--no-browser", action="store_true", help="Do not open a browser.")
    return parser


def run_open(
    path: str,
    host: str,
    port: int,
    open_browser: bool,
    trust: bool = False,
    run_timeout_s: float = DEFAULT_TIMEOUT_S,
) -> int:
    import uvicorn

    registry = WorkspaceRegistry()
    try:
        workspace = registry.open(path, trusted=trust)
    except NotADirectoryError as exc:
        print(f"codeflow: {exc}", file=sys.stderr)
        return 2

    url = f"http://{host}:{port}/"
    print(f"Opened workspace '{workspace.name}' ({workspace.root})")
    if not (web_dist_dir() / "index.html").is_file():
        print("Frontend not built; run `npm run build` or use `npm run dev`. Serving the API only.")
    print(f"Codeflow running at {url}")

    if open_browser:
        threading.Timer(1.0, webbrowser.open, args=(url,)).start()

    app = create_app(registry, run_timeout_s=run_timeout_s)
    uvicorn.run(app, host=host, port=port, log_level="warning")
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if args.command == "open":
        return run_open(
            args.path, args.host, args.port, not args.no_browser, args.trust, args.run_timeout
        )
    return 1  # unreachable: argparse enforces a command


if __name__ == "__main__":
    raise SystemExit(main())
