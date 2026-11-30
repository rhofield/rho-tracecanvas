import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import rho_tracecanvas_agent
from rho_tracecanvas_agent import discovery
from rho_tracecanvas_agent.discovery import InterpreterNotReady, check_interpreter
from rho_tracecanvas_server import app as app_module
from rho_tracecanvas_server.app import create_app


def test_isolated_agent_dir_holds_only_the_agent() -> None:
    package = Path(rho_tracecanvas_agent.__file__).resolve().parent
    target = discovery._isolated_agent_dir(package)
    assert [p.name for p in target.iterdir()] == ["rho_tracecanvas_agent"]
    assert (target / "rho_tracecanvas_agent" / "runner.py").read_bytes() == (
        package / "runner.py"
    ).read_bytes()
    assert discovery._isolated_agent_dir(package) == target  # reused, content-addressed


def test_checkout_uses_the_source_tree_directly() -> None:
    assert discovery.agent_pythonpath() == str(
        Path(rho_tracecanvas_agent.__file__).resolve().parents[1]
    )


def test_interpreter_check_names_missing_packages(monkeypatch: pytest.MonkeyPatch) -> None:
    check_interpreter(sys.executable)
    monkeypatch.setattr(discovery, "AGENT_REQUIREMENTS", ("pytest", "no_such_module_xyz"))
    with pytest.raises(InterpreterNotReady, match="missing no_such_module_xyz"):
        check_interpreter(sys.executable)
    with pytest.raises(InterpreterNotReady, match="Cannot start"):
        check_interpreter("/nonexistent/python")


def test_unready_interpreter_blocks_discovery(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("RHO_TRACECANVAS_PYTHON", "/nonexistent/python")
    client = TestClient(create_app(web_dist=tmp_path / "x", data_dir=tmp_path / "d"))
    workspace = client.post("/api/workspaces", json={"path": str(tmp_path)}).json()
    client.post(f"/api/workspaces/{workspace['id']}/trust")
    response = client.get(f"/api/workspaces/{workspace['id']}/tests")
    assert response.status_code == 422
    assert "Cannot start the project's Python" in response.json()["detail"]
    run = client.post("/api/runs", json={"workspaceId": workspace["id"], "testId": "t.py::t"})
    assert run.status_code == 422


def test_packaged_ui_is_preferred(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("RHO_TRACECANVAS_WEB_DIST", raising=False)
    (tmp_path / "index.html").write_text("packaged")
    monkeypatch.setattr(app_module, "_PACKAGED_WEB_DIST", tmp_path)
    assert app_module.web_dist_dir() == tmp_path
    monkeypatch.setenv("RHO_TRACECANVAS_WEB_DIST", "/elsewhere")
    assert app_module.web_dist_dir() == Path("/elsewhere")
