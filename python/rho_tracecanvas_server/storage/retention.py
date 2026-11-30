"""Bound how much recorded data TraceCanvas keeps (APP-05).

Recordings can hold credentials and personal data, so they should not pile up
forever. The policy removes the oldest finished runs first; a queued or
running run is never removed. A limit of 0 disables that limit.
"""

from __future__ import annotations

import time
from dataclasses import dataclass

from pydantic import Field

from rho_tracecanvas_agent.contracts.models import Contract
from rho_tracecanvas_server.storage.runs import ACTIVE_STATES, RunRecord, RunStore


class RetentionPolicy(Contract):
    max_runs_per_workspace: int = Field(default=50, ge=0)
    max_total_mb: int = Field(default=1024, ge=0)
    max_age_days: int = Field(default=30, ge=0)


@dataclass(frozen=True)
class _Sized:
    record: RunRecord
    size: int


def apply_retention(
    store: RunStore, policy: RetentionPolicy, now: float | None = None
) -> list[str]:
    """Delete runs outside the policy; returns the deleted run ids."""
    now = time.time() if now is None else now
    runs = [_Sized(r, store.size(r.id)) for r in store.list()]  # newest first
    finished = [r for r in runs if r.record.state not in ACTIVE_STATES]
    doomed: set[str] = set()

    if policy.max_age_days > 0:
        cutoff = now - policy.max_age_days * 86400
        doomed |= {r.record.id for r in finished if r.record.created_at < cutoff}

    if policy.max_runs_per_workspace > 0:
        seen: dict[str, int] = {}
        for r in runs:
            count = seen.get(r.record.workspace_id, 0) + 1
            seen[r.record.workspace_id] = count
            if count > policy.max_runs_per_workspace and r.record.state not in ACTIVE_STATES:
                doomed.add(r.record.id)

    if policy.max_total_mb > 0:
        budget = policy.max_total_mb * 1024 * 1024
        total = sum(r.size for r in runs if r.record.id not in doomed)
        for r in reversed(finished):  # oldest first
            if total <= budget:
                break
            if r.record.id not in doomed:
                doomed.add(r.record.id)
                total -= r.size

    for run_id in doomed:
        store.delete(run_id)
    return sorted(doomed)
