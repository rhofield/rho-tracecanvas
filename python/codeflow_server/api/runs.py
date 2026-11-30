from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import Field

from codeflow_agent.contracts.models import Contract
from codeflow_server.api.workspaces import trusted_workspace
from codeflow_server.services.runs import RunAlreadyFinished, RunService
from codeflow_server.storage.runs import RunNotFound, RunRecord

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
    try:
        return _service(request).start(workspace, body.test_id, body.timeout_seconds)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None


@router.get("")
def list_runs(request: Request, workspace_id: str | None = None) -> list[RunRecord]:
    return _service(request).store.list(workspace_id)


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
