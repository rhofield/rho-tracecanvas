"""Host, Origin and session-token checks on the local server (OSS-02)."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from rho_tracecanvas_server.app import create_app
from rho_tracecanvas_server.security import SessionSecurity

TOKEN = "t0ken-for-tests"
SEC = SessionSecurity(TOKEN, "127.0.0.1", 7420)
BASE = "http://127.0.0.1:7420"


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<html>ui</html>")
    return TestClient(
        create_app(web_dist=dist, data_dir=tmp_path / "data", security=SEC), base_url=BASE
    )


def authed(client: TestClient) -> TestClient:
    client.cookies.set(SEC.cookie_name, TOKEN)
    return client


def test_health_needs_no_token(client: TestClient) -> None:
    assert client.get("/api/health").status_code == 200


def test_api_requires_token(client: TestClient) -> None:
    assert client.get("/api/workspaces").status_code == 401
    assert (
        client.get("/api/workspaces", headers={"X-TraceCanvas-Token": "wrong"}).status_code == 401
    )
    assert client.get("/api/workspaces", headers={"X-TraceCanvas-Token": TOKEN}).status_code == 200
    assert authed(client).get("/api/workspaces").status_code == 200


def test_launch_url_sets_cookie_and_strips_token(client: TestClient) -> None:
    response = client.get(f"/?token={TOKEN}&run=abc", follow_redirects=False)
    assert response.status_code == 303
    assert response.headers["location"] == "/?run=abc"
    cookie = response.headers["set-cookie"]
    assert f"{SEC.cookie_name}={TOKEN}" in cookie
    assert "HttpOnly" in cookie and "SameSite=strict" in cookie
    assert client.get("/api/workspaces").status_code == 200  # cookie now held


def test_launch_url_with_wrong_token_is_refused(client: TestClient) -> None:
    assert client.get("/?token=nope", follow_redirects=False).status_code == 403


def test_static_ui_is_served_without_token(client: TestClient) -> None:
    assert client.get("/").text == "<html>ui</html>"


@pytest.mark.parametrize("host", ["evil.example:7420", "127.0.0.1:9999", "attacker.test"])
def test_foreign_host_is_refused(client: TestClient, host: str) -> None:
    # DNS rebinding: the attacker's name resolves to 127.0.0.1 but the Host header keeps it.
    response = authed(client).get("/api/workspaces", headers={"host": host})
    assert response.status_code == 403
    assert client.get("/", headers={"host": host}).status_code == 403


@pytest.mark.parametrize("host", ["127.0.0.1:7420", "localhost:7420"])
def test_loopback_hosts_are_accepted(client: TestClient, host: str) -> None:
    assert authed(client).get("/api/workspaces", headers={"host": host}).status_code == 200


def test_cross_origin_writes_are_refused(client: TestClient, tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    repo.mkdir()
    c = authed(client)
    evil = c.post(
        "/api/workspaces", json={"path": str(repo)}, headers={"origin": "https://evil.example"}
    )
    assert evil.status_code == 403
    same = c.post("/api/workspaces", json={"path": str(repo)}, headers={"origin": BASE})
    assert same.status_code == 201
    assert (
        c.post("/api/workspaces", json={"path": str(repo)}).status_code == 201
    )  # no Origin: non-browser


def test_wildcard_bind_skips_host_check_but_keeps_token(tmp_path: Path) -> None:
    sec = SessionSecurity(TOKEN, "0.0.0.0", 7420)
    c = TestClient(
        create_app(web_dist=tmp_path, data_dir=tmp_path / "d", security=sec),
        base_url="http://lan-box:7420",
    )
    assert c.get("/api/workspaces").status_code == 401
    assert c.get("/api/workspaces", headers={"X-TraceCanvas-Token": TOKEN}).status_code == 200


def test_launch_uses_env_token_or_random(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("RHO_TRACECANVAS_TOKEN", "fixed")
    assert SessionSecurity.for_launch("127.0.0.1", 1).token == "fixed"
    monkeypatch.delenv("RHO_TRACECANVAS_TOKEN")
    a, b = SessionSecurity.for_launch("127.0.0.1", 1), SessionSecurity.for_launch("127.0.0.1", 1)
    assert a.token != b.token and len(a.token) >= 32
    assert a.launch_url() == f"http://127.0.0.1:1/?token={a.token}"
