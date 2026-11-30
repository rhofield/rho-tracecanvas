"""Ship the built web UI inside the wheel as ``rho_tracecanvas_server/web``.

Build the UI first (`npm run build`); `npm run package` does both. Set
RHO_TRACECANVAS_SKIP_WEB=1 to build an API-only wheel.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from hatchling.builders.hooks.plugin.interface import BuildHookInterface


class WebUiHook(BuildHookInterface):
    PLUGIN_NAME = "rho-tracecanvas-web"

    def initialize(self, version: str, build_data: dict[str, Any]) -> None:
        # Editable installs (`uv sync`) serve the UI from the checkout, so they need no build.
        if (
            self.target_name != "wheel"
            or version == "editable"
            or os.environ.get("RHO_TRACECANVAS_SKIP_WEB")
        ):
            return
        dist = Path(self.root) / "apps" / "web" / "dist"
        if not (dist / "index.html").is_file():
            raise RuntimeError(
                "apps/web/dist is missing: run `npm run build` first "
                "(or set RHO_TRACECANVAS_SKIP_WEB=1 for an API-only wheel)."
            )
        build_data["force_include"][str(dist)] = "rho_tracecanvas_server/web"
