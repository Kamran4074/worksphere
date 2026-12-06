"""Analytics endpoints. Stateless: each request carries the tasks to analyse; nothing is stored."""

from __future__ import annotations

import hmac
import time

from fastapi import APIRouter, Depends, Header, HTTPException, Request

from worksphere_reports import cycle_time, delivery, project_health, workload

from .config import Settings
from .schemas import AnalyticsRequest


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def require_api_key(
    settings: Settings = Depends(get_settings),
    x_api_key: str | None = Header(default=None, alias="X-API-Key"),
) -> None:
    """Service-to-service authentication: only Express knows the shared key.
    compare_digest takes the same time for any wrong key (no timing leak)."""
    expected = settings.api_key.get_secret_value()
    if not x_api_key or not hmac.compare_digest(x_api_key.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Missing or invalid service API key")


def checked(body: AnalyticsRequest, settings: Settings = Depends(get_settings)) -> AnalyticsRequest:
    if len(body.tasks) > settings.max_tasks:
        raise HTTPException(status_code=413, detail=f"Too many tasks: the limit is {settings.max_tasks} per request")
    return body


router = APIRouter(prefix="/v1/analytics", tags=["analytics"], dependencies=[Depends(require_api_key)])


def envelope(body: AnalyticsRequest, data: object, started: float) -> dict:
    return {
        "data": data,
        "meta": {
            "organizationId": body.organization_id,
            "asOf": body.as_of.isoformat(),
            "taskCount": len(body.tasks),
            "durationMs": round((time.perf_counter() - started) * 1000, 1),
        },
    }


@router.post("/project-health", summary="Progress, overdue work and health status per project")
def project_health_endpoint(body: AnalyticsRequest = Depends(checked)) -> dict:
    started = time.perf_counter()
    return envelope(body, project_health(body.states(), body.as_of), started)


@router.post("/workload", summary="Open work per assignee, with an overloaded flag")
def workload_endpoint(body: AnalyticsRequest = Depends(checked)) -> dict:
    started = time.perf_counter()
    return envelope(body, workload(body.states(), body.as_of, body.overloaded_above), started)


@router.post("/cycle-time", summary="Created → done statistics over completed tasks")
def cycle_time_endpoint(body: AnalyticsRequest = Depends(checked)) -> dict:
    started = time.perf_counter()
    return envelope(body, cycle_time(body.states()), started)


@router.post("/delivery", summary="Completed tasks per ISO week and on-time rate")
def delivery_endpoint(body: AnalyticsRequest = Depends(checked)) -> dict:
    started = time.perf_counter()
    return envelope(body, delivery(body.states(), body.as_of, body.weeks), started)


@router.post("/summary", summary="All four analytics in one call (used by Express)")
def summary_endpoint(body: AnalyticsRequest = Depends(checked)) -> dict:
    started = time.perf_counter()
    states = body.states()
    data = {
        "projectHealth": project_health(states, body.as_of),
        "workload": workload(states, body.as_of, body.overloaded_above),
        "cycleTime": cycle_time(states),
        "delivery": delivery(states, body.as_of, body.weeks),
    }
    return envelope(body, data, started)
