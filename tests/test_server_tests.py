from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from rho_tracecanvas_server.app import create_app
from rho_tracecanvas_server.workspaces import project_python

EXAMPLE = Path(__file__).resolve().parents[1] / "examples" / "basic_project"


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    return TestClient(create_app(web_dist=tmp_path / "no-dist"))


def _open(client: TestClient, path: Path) -> dict:
    return client.post("/api/workspaces", json={"path": str(path)}).json()


def test_discovery_requires_trust(client: TestClient) -> None:
    workspace = _open(client, EXAMPLE)
    assert workspace["trusted"] is False
    assert client.get(f"/api/workspaces/{workspace['id']}/tests").status_code == 403

    trusted = client.post(f"/api/workspaces/{workspace['id']}/trust").json()
    assert trusted["trusted"] is True
    # Reopening keeps the trust decision.
    assert _open(client, EXAMPLE)["trusted"] is True


def test_lists_tests_after_trust(client: TestClient) -> None:
    workspace = _open(client, EXAMPLE)
    client.post(f"/api/workspaces/{workspace['id']}/trust")
    listing = client.get(f"/api/workspaces/{workspace['id']}/tests").json()
    ids = [t["nodeId"] for t in listing["tests"]]
    assert "tests/test_checkout.py::test_checkout_totals_an_order" in ids
    first = listing["tests"][0]
    assert set(first) == {"nodeId", "name", "filePath", "line", "markers"}


def test_collection_failure_is_reported(client: TestClient, tmp_path: Path) -> None:
    repo = tmp_path / "broken"
    repo.mkdir()
    (repo / "test_broken.py").write_text("import does_not_exist\n")
    workspace = _open(client, repo)
    client.post(f"/api/workspaces/{workspace['id']}/trust")
    response = client.get(f"/api/workspaces/{workspace['id']}/tests")
    assert response.status_code == 422
    assert "does_not_exist" in response.json()["detail"]


def test_prefers_the_project_virtualenv(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("RHO_TRACECANVAS_PYTHON", raising=False)
    python = tmp_path / ".venv" / "bin" / "python"
    python.parent.mkdir(parents=True)
    python.write_text("")
    assert project_python(tmp_path) == str(python)
    monkeypatch.setenv("RHO_TRACECANVAS_PYTHON", "/opt/py")
    assert project_python(tmp_path) == "/opt/py"
