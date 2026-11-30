"""FastAPI application factory."""

from __future__ import annotations

import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from rho_tracecanvas_server import __version__
from rho_tracecanvas_server.analysis.cache import IndexCache
from rho_tracecanvas_server.api import runs, workspaces
from rho_tracecanvas_server.security import SessionSecurity, install
from rho_tracecanvas_server.services.runs import DEFAULT_TIMEOUT_S, RunService
from rho_tracecanvas_server.storage.retention import RetentionPolicy
from rho_tracecanvas_server.storage.runs import RunStore, default_rho_tracecanvas_home
from rho_tracecanvas_server.workspaces import WorkspaceRegistry

# Installed wheel: the built UI ships inside the package.
_PACKAGED_WEB_DIST = Path(__file__).resolve().parent / "web"
# Repo checkout layout: python/rho_tracecanvas_server/app.py -> apps/web/dist
_CHECKOUT_WEB_DIST = Path(__file__).resolve().parents[2] / "apps" / "web" / "dist"


def web_dist_dir() -> Path:
    override = os.environ.get("RHO_TRACECANVAS_WEB_DIST")
    if override:
        return Path(override)
    if (_PACKAGED_WEB_DIST / "index.html").is_file():
        return _PACKAGED_WEB_DIST
    return _CHECKOUT_WEB_DIST


def create_app(
    registry: WorkspaceRegistry | None = None,
    web_dist: Path | None = None,
    data_dir: Path | None = None,
    run_timeout_s: float = DEFAULT_TIMEOUT_S,
    retention: RetentionPolicy | None = None,
    security: SessionSecurity | None = None,
) -> FastAPI:
    """Build the app. ``security`` must be set whenever it is served on a real socket."""
    app = FastAPI(title="TraceCanvas", version=__version__)
    if security is not None:
        install(app, security)
    app.state.workspaces = registry or WorkspaceRegistry()
    app.state.symbol_indexes = IndexCache()
    app.state.test_listings = {}
    app.state.ready_interpreters = set()
    app.state.runs = RunService(
        RunStore((data_dir or default_rho_tracecanvas_home()) / "runs"),
        default_timeout_s=run_timeout_s,
        retention=retention,
    )

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "version": __version__}

    app.include_router(workspaces.router, prefix="/api")
    app.include_router(runs.router, prefix="/api")

    dist = web_dist or web_dist_dir()
    if (dist / "index.html").is_file():
        app.mount("/", StaticFiles(directory=dist, html=True), name="web")

    return app
