# WorkSphere Analytics (FastAPI)

An independently deployable, **stateless** analytics service. Express (the system of record) sends it a snapshot
of an organization's tasks; the service returns project health, workload, cycle time and delivery analytics.
It has no database and stores nothing. The calculations live in the shared package `worksphere_reports`
(`../python-package`).

## Setup

```powershell
cd analytics-service
py -3.11 -m venv .venv
.venv\Scripts\activate
pip install -e ../python-package -e ".[dev]"
Copy-Item .env.example .env        # then set ANALYTICS_API_KEY (same value as in backend/.env)

uvicorn app.main:create_app --factory --port 8000 --reload
```

- Swagger UI: http://localhost:8000/docs · OpenAPI JSON: http://localhost:8000/openapi.json
- Tests: `pytest` · Benchmark: `python benchmarks/benchmark.py`

## Configuration (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `ANALYTICS_API_KEY` | required (≥ 32 chars) | shared secret; callers send it as `X-API-Key` |
| `ANALYTICS_MAX_TASKS` | 50000 | largest task list accepted per request (413 above) |
| `LOG_LEVEL` | INFO | JSON logs to stdout |

The service refuses to start with a missing or short key.

## Endpoints

| Method | Path | Auth | Returns |
|---|---|---|---|
| GET | `/health` | none | `{"status":"ok"}`: the process is alive |
| GET | `/ready` | none | `{"status":"ready"}`: config loaded and the analytics engine works |
| POST | `/v1/analytics/project-health` | `X-API-Key` | per project: progress, overdue, on-time rate, `ON_TRACK` / `AT_RISK` / `OFF_TRACK` |
| POST | `/v1/analytics/workload` | `X-API-Key` | open work per assignee by status, `overloaded` flag |
| POST | `/v1/analytics/cycle-time` | `X-API-Key` | created → done: count, average, median, p90 (days) |
| POST | `/v1/analytics/delivery` | `X-API-Key` | completed per ISO week (last N weeks), on-time rate |
| POST | `/v1/analytics/summary` | `X-API-Key` | all four in one call (what Express uses) |

Request body (all analytics endpoints):

```json
{
  "organization_id": "acme",
  "as_of": "2026-12-02",
  "weeks": 8,
  "overloaded_above": 8,
  "tasks": [
    { "id": "t1", "organization_id": "acme", "project_id": "p1", "status": "DONE", "assignee_id": "u1",
      "due_date": "2026-11-20", "created_at": "2026-11-01T09:00:00Z", "completed_at": "2026-11-11T09:00:00Z" }
  ]
}
```

Response: `{"data": ..., "meta": {"organizationId", "asOf", "taskCount", "durationMs"}}`.
Errors use the same shape as Express: `{"error": {"code", "message", "details"?, "requestId"}}`.

## Validation rules

- Unknown fields are rejected (`extra="forbid"`): typos don't pass silently.
- Every task must belong to `organization_id`: a request can never mix tenants.
- Task ids must be unique; `completed_at` is set **iff** status is `DONE` (same rule as the database CHECK);
  `completed_at ≥ created_at`.
- `weeks` 1–52; at most `ANALYTICS_MAX_TASKS` tasks; bodies over 20 MB are refused (413).
- Validation errors list at most 20 field errors.

## Health rules

| Status | Rule |
|---|---|
| `OFF_TRACK` | 25% or more of the open tasks are overdue |
| `AT_RISK` | any overdue task, or on-time delivery below 80% |
| `ON_TRACK` | otherwise |

Thresholds are constants at the top of the analytics section in `worksphere_reports/metrics.py`.
