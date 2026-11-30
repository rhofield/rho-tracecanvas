from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import Field

from rho_tracecanvas_agent.contracts.models import Contract
from rho_tracecanvas_server.api.workspaces import ready_interpreter, trusted_workspace
from rho_tracecanvas_server.services.runs import RunAlreadyFinished, RunService, RunStillActive
from rho_tracecanvas_server.storage.retention import RetentionPolicy
from rho_tracecanvas_server.storage.runs import RunNotFound, RunRecord

router = APIRouter(prefix="/runs", tags=["runs"])


class StartRunRequest(Contract):
    workspace_id: str
    test_id: str
    timeout_seconds: float | None = Field(default=None, gt=0, le=24 * 3600)


def _service(request: Request) -> RunService:
    return request.app.state.runs


@router.post("", status_code=202)
def start_run(body: StartRunRequest, request: Request) -> RunRecord:
    """Record one test in the background; poll ``GET /runs/{id}`` for its state."""
    workspace = trusted_workspace(body.workspace_id, request)
    ready_interpreter(workspace, request)
    try:
        return _service(request).start(workspace, body.test_id, body.timeout_seconds)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None


@router.get("")
def list_runs(request: Request, workspace_id: str | None = None) -> list[RunRecord]:
    return _service(request).store.list(workspace_id)


class StorageSummary(Contract):
    runs: int
    bytes: int
    policy: RetentionPolicy


@router.get("/storage")
def storage_summary(request: Request, workspace_id: str | None = None) -> StorageSummary:
    """How many runs are kept and how much disk they use, with the retention policy."""
    service = _service(request)
    runs = service.store.list(workspace_id)
    return StorageSummary(
        runs=len(runs),
        bytes=sum(service.store.size(r.id) for r in runs),
        policy=service.retention,
    )


@router.delete("", status_code=200)
def clear_runs(request: Request, workspace_id: str) -> dict[str, list[str]]:
    """Delete a workspace's finished runs; active runs are kept."""
    return {"deleted": _service(request).clear(workspace_id)}


@router.delete("/{run_id}", status_code=204)
def delete_run(run_id: str, request: Request) -> None:
    try:
        _service(request).delete(run_id)
    except RunNotFound:
        raise HTTPException(status_code=404, detail="Run not found") from None
    except RunStillActive:
        raise HTTPException(status_code=409, detail="Cancel the run before deleting it") from None


@router.get("/{run_id}")
def get_run(run_id: str, request: Request) -> RunRecord:
    try:
        return _service(request).store.get(run_id)
    except RunNotFound:
        raise HTTPException(status_code=404, detail="Run not found") from None


@router.post("/{run_id}/cancel", status_code=202)
def cancel_run(run_id: str, request: Request) -> RunRecord:
    try:
        return _service(request).cancel(run_id)
    except RunNotFound:
        raise HTTPException(status_code=404, detail="Run not found") from None
    except RunAlreadyFinished:
        raise HTTPException(status_code=409, detail="The run has already finished") from None


@router.get("/{run_id}/trace")
def get_trace(run_id: str, request: Request) -> FileResponse:
    """The run's versioned trace file (JSON Lines)."""
    try:
        path = _service(request).store.trace_path(run_id)
    except RunNotFound:
        raise HTTPException(status_code=404, detail="This run has no recording") from None
    return FileResponse(path, media_type="application/x-ndjson")
