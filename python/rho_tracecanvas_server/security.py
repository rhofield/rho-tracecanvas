"""Protect the local server from other websites and local processes.

Binding to 127.0.0.1 is not enough on its own: any page open in the user's
browser can send requests to it (CSRF), and a hostile domain that resolves to
127.0.0.1 can read the responses (DNS rebinding). Runs execute code, so every
``/api`` request (except the health check) must:

* carry a ``Host`` header naming this server (blocks DNS rebinding);
* if it changes state, carry no ``Origin`` or this server's own origin (blocks CSRF);
* present the per-launch session token, either as the ``SameSite=Strict``
  cookie set when the browser opens the launch URL, or as the
  ``X-TraceCanvas-Token`` header (used by the Vite dev proxy and scripts).
"""

from __future__ import annotations

import dataclasses
import ipaddress
import os
import secrets
from urllib.parse import urlencode

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response

TOKEN_ENV = "RHO_TRACECANVAS_TOKEN"
TOKEN_HEADER = "x-tracecanvas-token"
TOKEN_QUERY = "token"
_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
_OPEN_PATHS = {"/api/health"}


def _is_wildcard(host: str) -> bool:
    try:
        return ipaddress.ip_address(host.strip("[]")).is_unspecified
    except ValueError:
        return False


@dataclasses.dataclass(frozen=True)
class SessionSecurity:
    """Settings for one server launch."""

    token: str
    host: str
    port: int

    @classmethod
    def for_launch(cls, host: str, port: int) -> SessionSecurity:
        """A random token, or ``$RHO_TRACECANVAS_TOKEN`` when set (for frontend development)."""
        return cls(os.environ.get(TOKEN_ENV) or secrets.token_urlsafe(32), host, port)

    @property
    def cookie_name(self) -> str:
        # Cookies are not port-scoped, so two servers on different ports need different names.
        return f"rho_tracecanvas_session_{self.port}"

    @property
    def allowed_hosts(self) -> set[str] | None:
        """``Host`` header values to accept; ``None`` accepts any (wildcard bind)."""
        if _is_wildcard(self.host):
            return None
        names = {self.host}
        if self.host in {"127.0.0.1", "localhost", "::1", "[::1]"}:
            names |= {"127.0.0.1", "localhost", "[::1]"}
        return {f"{name}:{self.port}" for name in names}

    def launch_url(self) -> str:
        host = f"[{self.host}]" if ":" in self.host and not self.host.startswith("[") else self.host
        return f"http://{host}:{self.port}/?{urlencode({TOKEN_QUERY: self.token})}"

    def token_matches(self, candidate: str | None) -> bool:
        return candidate is not None and secrets.compare_digest(candidate, self.token)


def _deny(status: int, detail: str) -> Response:
    return JSONResponse({"detail": detail}, status_code=status)


def install(app: FastAPI, security: SessionSecurity) -> None:
    """Add the Host, Origin and session-token checks to ``app``."""

    @app.middleware("http")
    async def guard(request: Request, call_next):  # type: ignore[no-untyped-def]
        allowed = security.allowed_hosts
        host = request.headers.get("host", "")
        if allowed is not None and host not in allowed:
            return _deny(403, "Unexpected Host header")

        path = request.url.path
        if not path.startswith("/api/") and path != "/api":
            # The launch URL hands the token to the browser: store it in a cookie,
            # then redirect to the same page without it so it leaves the address bar.
            supplied = request.query_params.get(TOKEN_QUERY)
            if supplied is not None and request.method == "GET":
                if not security.token_matches(supplied):
                    return _deny(403, "Invalid session token")
                rest = [(k, v) for k, v in request.query_params.multi_items() if k != TOKEN_QUERY]
                target = path + (f"?{urlencode(rest)}" if rest else "")
                response = RedirectResponse(target, status_code=303)
                response.set_cookie(
                    security.cookie_name,
                    security.token,
                    httponly=True,
                    samesite="strict",
                    path="/",
                )
                return response
            return await call_next(request)

        if path in _OPEN_PATHS:
            return await call_next(request)

        if request.method not in _SAFE_METHODS:
            origin = request.headers.get("origin")
            if (
                origin is not None
                and allowed is not None
                and origin.removeprefix("http://") not in allowed
            ):
                return _deny(403, "Cross-origin request refused")

        supplied = request.headers.get(TOKEN_HEADER) or request.cookies.get(security.cookie_name)
        if not security.token_matches(supplied):
            return _deny(
                401,
                "Missing or invalid session token. "
                "Open the URL that `rho-tracecanvas open` prints.",
            )
        return await call_next(request)
