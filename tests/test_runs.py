import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from rho_tracecanvas_server.app import create_app
from rho_tracecanvas_server.storage.runs import RunRecord, RunStore

EXAMPLE = Path(__file__).resolve().parents[1] / "examples" / "basic_project"
TEST_ID = "tests/test_checkout.py::test_checkout_totals_an_order"


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    return TestClient(create_app(web_dist=tmp_path / "no-dist", data_dir=tmp_path / "data"))


def _trusted(client: TestClient) -> str:
    workspace_id = client.post("/api/workspaces", json={"path": str(EXAMPLE)}).json()["id"]
    client.post(f"/api/workspaces/{workspace_id}/trust")
    return workspace_id


def wait_for(client: TestClient, run_id: str, timeout: float = 60) -> dict:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        run = client.get(f"/api/runs/{run_id}").json()
        if run["state"] not in ("queued", "running"):
            return run
        time.sleep(0.1)
    raise AssertionError(f"run {run_id} did not finish")


def test_runs_require_a_trusted_workspace(client: TestClient) -> None:
    workspace_id = client.post("/api/workspaces", json={"path": str(EXAMPLE)}).json()["id"]
    response = client.post("/api/runs", json={"workspaceId": workspace_id, "testId": TEST_ID})
    assert response.status_code == 403


def test_records_a_test_and_keeps_it_in_history(client: TestClient) -> None:
    workspace_id = _trusted(client)
    started = client.post("/api/runs", json={"workspaceId": workspace_id, "testId": TEST_ID})
    assert started.status_code == 202
    run = wait_for(client, started.json()["id"])
    assert run["state"] == "passed"
    assert run["hasTrace"] and run["traceBytes"] > 0
    assert run["testId"] == TEST_ID

    trace = client.get(f"/api/runs/{run['id']}/trace")
    assert trace.status_code == 200
    assert trace.text.startswith('{"kind":"header"')
    assert f'"workspaceId":"{workspace_id}"' in trace.text.splitlines()[0]

    history = client.get("/api/runs", params={"workspace_id": workspace_id}).json()
    assert [r["id"] for r in history] == [run["id"]]
    assert client.get("/api/runs", params={"workspace_id": "other"}).json() == []


def test_failed_collection_reports_output(client: TestClient) -> None:
    workspace_id = _trusted(client)
    started = client.post(
        "/api/runs", json={"workspaceId": workspace_id, "testId": "tests/test_missing.py::test_x"}
    ).json()
    run = wait_for(client, started["id"])
    assert run["state"] in ("not_run", "error")
    assert run["message"]
    assert client.get(f"/api/runs/{run['id']}/trace").status_code == 404


def test_rejects_option_like_test_ids(client: TestClient) -> None:
    workspace_id = _trusted(client)
    response = client.post("/api/runs", json={"workspaceId": workspace_id, "testId": "--rootdir=/"})
    assert response.status_code == 400


def test_history_survives_restart_and_interrupted_runs_are_cancelled(tmp_path: Path) -> None:
    store = RunStore(tmp_path / "data" / "runs")
    store.save(
        RunRecord(
            id="run-old", workspace_id="w", test_id="t", state="running", created_at=time.time() - 9
        )
    )
    store.save(
        RunRecord(
            id="run-done", workspace_id="w", test_id="t", state="passed", created_at=time.time()
        )
    )
    client = TestClient(create_app(web_dist=tmp_path / "no-dist", data_dir=tmp_path / "data"))
    runs = client.get("/api/runs").json()
    assert [(r["id"], r["state"]) for r in runs] == [
        ("run-done", "passed"),
        ("run-old", "cancelled"),
    ]
    assert client.get("/api/runs/..").status_code == 404


SLOW = "import time\n\ndef test_slow():\n    time.sleep(30)\n"


def _slow_workspace(client: TestClient, tmp_path: Path) -> str:
    repo = tmp_path / "slow"
    repo.mkdir()
    (repo / "test_slow.py").write_text(SLOW)
    workspace_id = client.post("/api/workspaces", json={"path": str(repo)}).json()["id"]
    client.post(f"/api/workspaces/{workspace_id}/trust")
    return workspace_id


def test_cancels_running_and_queued_runs(client: TestClient, tmp_path: Path) -> None:
    workspace_id = _slow_workspace(client, tmp_path)
    body = {"workspaceId": workspace_id, "testId": "test_slow.py::test_slow"}
    first = client.post("/api/runs", json=body).json()
    queued = client.post("/api/runs", json=body).json()
    deadline = time.monotonic() + 30
    while client.get(f"/api/runs/{first['id']}").json()["state"] != "running":
        assert time.monotonic() < deadline
        time.sleep(0.05)

    assert client.post(f"/api/runs/{queued['id']}/cancel").json()["state"] == "cancelled"
    assert client.post(f"/api/runs/{first['id']}/cancel").status_code == 202
    assert wait_for(client, first["id"], timeout=20)["state"] == "cancelled"
    assert client.get(f"/api/runs/{queued['id']}").json()["state"] == "cancelled"
    assert client.post(f"/api/runs/{first['id']}/cancel").status_code == 409
    assert client.post("/api/runs/run-missing/cancel").status_code == 404


def test_applies_the_requested_timeout(client: TestClient, tmp_path: Path) -> None:
    workspace_id = _slow_workspace(client, tmp_path)
    started = client.post(
        "/api/runs",
        json={
            "workspaceId": workspace_id,
            "testId": "test_slow.py::test_slow",
            "timeoutSeconds": 1,
        },
    ).json()
    run = wait_for(client, started["id"], timeout=20)
    assert run["state"] == "timeout"
    assert run["message"].startswith("Stopped after the 1 s timeout")
    bad = {"workspaceId": workspace_id, "testId": "test_slow.py::test_slow", "timeoutSeconds": 0}
    assert client.post("/api/runs", json=bad).status_code == 422
