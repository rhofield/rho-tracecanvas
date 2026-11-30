import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from codeflow_server.app import create_app
from codeflow_server.storage.runs import RunRecord, RunStore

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
        RunRecord(id="run-old", workspace_id="w", test_id="t", state="running", created_at=1)
    )
    store.save(
        RunRecord(id="run-done", workspace_id="w", test_id="t", state="passed", created_at=2)
    )
    client = TestClient(create_app(web_dist=tmp_path / "no-dist", data_dir=tmp_path / "data"))
    runs = client.get("/api/runs").json()
    assert [(r["id"], r["state"]) for r in runs] == [
        ("run-done", "passed"),
        ("run-old", "cancelled"),
    ]
    assert client.get("/api/runs/..").status_code == 404
