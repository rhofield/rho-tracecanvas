import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from rho_tracecanvas_server.app import create_app
from rho_tracecanvas_server.storage.retention import RetentionPolicy, apply_retention
from rho_tracecanvas_server.storage.runs import RunRecord, RunStore

DAY = 86400.0
NOW = 100 * DAY


def _run(store: RunStore, run_id: str, age_days: float, workspace: str = "w", **kw) -> None:
    store.save(
        RunRecord(
            id=run_id,
            workspace_id=workspace,
            test_id="t",
            state=kw.pop("state", "passed"),
            created_at=NOW - age_days * DAY,
        )
    )
    if size := kw.pop("size", 0):
        (store.run_dir(run_id) / "trace.jsonl").write_bytes(b"x" * size)


@pytest.fixture
def store(tmp_path: Path) -> RunStore:
    return RunStore(tmp_path / "runs")


def _ids(store: RunStore) -> list[str]:
    return [r.id for r in store.list()]


def test_keeps_the_newest_runs_per_workspace(store: RunStore) -> None:
    for i in range(4):
        _run(store, f"a{i}", age_days=i)
    _run(store, "b0", age_days=9, workspace="other")
    policy = RetentionPolicy(max_runs_per_workspace=2, max_total_mb=0, max_age_days=0)
    assert apply_retention(store, policy, now=NOW) == ["a2", "a3"]
    assert _ids(store) == ["a0", "a1", "b0"]


def test_expires_old_runs_but_never_active_ones(store: RunStore) -> None:
    _run(store, "new", age_days=1)
    _run(store, "old", age_days=40)
    _run(store, "old-running", age_days=40, state="running")
    policy = RetentionPolicy(max_runs_per_workspace=0, max_total_mb=0, max_age_days=30)
    assert apply_retention(store, policy, now=NOW) == ["old"]


def test_caps_total_size_oldest_first(store: RunStore) -> None:
    mb = 1024 * 1024 - 4096  # leaves room for each run.json
    _run(store, "r1", age_days=3, size=mb)
    _run(store, "r2", age_days=2, size=mb)
    _run(store, "r3", age_days=1, size=mb)
    policy = RetentionPolicy(max_runs_per_workspace=0, max_total_mb=2, max_age_days=0)
    assert apply_retention(store, policy, now=NOW) == ["r1"]
    assert _ids(store) == ["r3", "r2"]


def test_zero_disables_every_limit(store: RunStore) -> None:
    for i in range(3):
        _run(store, f"r{i}", age_days=400, size=10)
    policy = RetentionPolicy(max_runs_per_workspace=0, max_total_mb=0, max_age_days=0)
    assert apply_retention(store, policy, now=NOW) == []


def test_delete_and_clear_through_the_api(tmp_path: Path) -> None:
    store = RunStore(tmp_path / "data" / "runs")
    for run_id in ("r1", "r2"):
        store.save(
            RunRecord(
                id=run_id, workspace_id="w", test_id="t", state="passed", created_at=time.time()
            )
        )
    store.save(
        RunRecord(
            id="r3", workspace_id="other", test_id="t", state="failed", created_at=time.time()
        )
    )
    client = TestClient(create_app(web_dist=tmp_path / "x", data_dir=tmp_path / "data"))

    summary = client.get("/api/runs/storage").json()
    assert summary["runs"] == 3 and summary["bytes"] > 0
    assert summary["policy"] == {"maxRunsPerWorkspace": 50, "maxTotalMb": 1024, "maxAgeDays": 30}

    assert client.delete("/api/runs/r1").status_code == 204
    assert client.delete("/api/runs/r1").status_code == 404
    assert client.delete("/api/runs", params={"workspace_id": "w"}).json() == {"deleted": ["r2"]}
    assert [r["id"] for r in client.get("/api/runs").json()] == ["r3"]


def test_active_runs_cannot_be_deleted(tmp_path: Path) -> None:
    client = TestClient(create_app(web_dist=tmp_path / "x", data_dir=tmp_path / "data"))
    service = client.app.state.runs  # type: ignore[attr-defined]
    service.store.save(
        RunRecord(id="live", workspace_id="w", test_id="t", state="running", created_at=1e12)
    )
    assert client.delete("/api/runs/live").status_code == 409
    assert client.delete("/api/runs", params={"workspace_id": "w"}).json() == {"deleted": []}
