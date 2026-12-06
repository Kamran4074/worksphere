# Assessment 06: FastAPI Analytics Service

**Branch:** `feat/a06-analytics` · **Tag:** `assessment-06`

## 1. Objective

Build an independently deployable FastAPI service for project health, workload, cycle-time and delivery analytics.
Validate payloads, authenticate service requests, and expose health/readiness endpoints.

## 2. What I built

```
Browser ─► Next.js ─► Express  GET /orgs/:orgId/analytics[/projects/:projectId]
                       │  1. tenant + permission check (analytics:read)
                       │  2. loads this org's task snapshots from PostgreSQL
                       │  3. POST /v1/analytics/summary  (X-API-Key, X-Request-Id, 3 s timeout)
                       ▼
                     FastAPI analytics (8000) ─► worksphere_reports (A05 package) ─► result
```

| Part | Where |
|---|---|
| FastAPI app factory, JSON logs, request-id middleware, body-size limit, `/health`, `/ready` | `analytics-service/app/main.py` |
| Settings from env, validated at startup (`SecretStr` key ≥ 32 chars) | `app/config.py` |
| Pydantic request models: tenant consistency, unique ids, DONE ⇔ completed_at, no unknown fields | `app/schemas.py` |
| Service API key (`X-API-Key`, constant-time compare) + five analytics endpoints | `app/routes.py` |
| Error responses in the Express format | `app/errors.py` |
| Analytics calculations (project health, workload, cycle time, delivery) | `python-package/src/worksphere_reports/metrics.py` |
| Express client: timeout, 502/503 mapping, request-id propagation | `backend/src/modules/analytics/analytics.client.ts` |
| Express endpoints + `analytics:read` permission (owner, PM, auditor) | `backend/src/modules/analytics/` |

## 3. How to run

```powershell
# 1. Service
cd analytics-service
py -3.11 -m venv .venv; .venv\Scripts\activate
pip install -e ../python-package -e ".[dev]"
Copy-Item .env.example .env          # set ANALYTICS_API_KEY
uvicorn app.main:create_app --factory --port 8000

# 2. Express: put the SAME key in backend/.env as ANALYTICS_API_KEY, then
cd backend; npm run dev
```

Swagger UI: http://localhost:8000/docs. Express calls: `backend/requests.http` (requests 17–19).

## 4. Design decisions

1. **Stateless compute; Express owns the data.** FastAPI never touches PostgreSQL. Express already enforces tenants
   and permissions, so the analytics service cannot leak data it was never given. It can scale or restart freely.
2. **One shared package.** The CLI (A05) and the API use the same `worksphere_reports` functions, so the numbers
   always match and the logic is tested once.
3. **Service-to-service auth with a shared key** (`X-API-Key`, `hmac.compare_digest`). The key is checked before the
   body is validated, so an unauthenticated caller learns nothing. In production the service is only reachable on
   the private network; the key is a second layer.
4. **Validate as if Express had bugs.** The service rejects mixed organizations, duplicate ids, impossible dates and
   unknown fields. A bug on the Node side produces a 400, not a wrong chart.
5. **Failures are bounded.** Express uses a 3 s timeout (`AbortSignal.timeout`). Timeout, unreachable or 5xx → 503
   "temporarily unavailable"; 4xx → 502. The service's own message is logged, never shown to the user.
6. **One request id across services.** Express forwards `X-Request-Id`; FastAPI logs it, so one user action can be
   followed in both logs.
7. **`/health` vs `/ready`.** Health = the process is running. Ready = configuration loaded and the analytics engine
   computes a result. There is no database, so readiness does not check one.
8. **`summary` endpoint.** Express needs all four analytics for a dashboard; one call instead of four halves latency
   and load. The individual endpoints remain for other clients.

## 5. Tests

| Suite | Count | Covers |
|---|---|---|
| `analytics-service/tests/test_api.py` | 22 | each endpoint's numbers; empty input; **401 on every endpoint without/with a wrong key**; auth before validation; mixed tenants; duplicate ids; DONE without completed_at; completed < created; field-level error paths; unknown fields; option ranges; 413 limit; malformed JSON; health/ready; request-id propagation; **unexpected exception → safe 500** |
| `analytics-service/tests/test_config.py` | 3 | missing/short key fails fast; key hidden in repr |
| `python-package/tests/test_analytics_metrics.py` | 6 | health thresholds, late delivery → AT_RISK, workload + overload flag, cycle-time percentiles, delivery weeks |
| `backend/tests/analytics.test.ts` | 9 | Express sends key + request id; only this project/org's tasks; snapshot fields; cross-tenant 404 without calling the service; member 403; invalid `weeks`; **timeout → 503 within 1.5 s**; 5xx → 503; 4xx → 502 without leaking; unreachable → 503 |

Captured runs (2026-12-06):

```
analytics-service   25 passed
python-package      38 passed
backend             Test Files 10 passed (10)   Tests 106 passed (106)
```

### Benchmark (`analytics-service/benchmarks/benchmark.py`, in-process)

```
   tasks | median ms   p95 ms | service ms
     100 |      11.1    125.2 |        0.6
   1,000 |      26.8     45.8 |        4.0
  10,000 |     125.6    177.8 |       34.3
  50,000 |     684.3    734.8 |      235.9
```

"service ms" is the calculation only. The rest is JSON parsing and Pydantic validation of every task.

### End-to-end check (real services, seed data)

`GET /api/v1/orgs/<acme>/analytics/projects/<website>?weeks=4` as `pm@acme.test` returned project health
`ON_TRACK` (5 tasks, 1 done, 0 overdue), workload for 4 assignees, cycle time 4.41 days and 4 delivery weeks.
The FastAPI log line for that call carried the same request id (`demo-a06-1`).

## 6. Evidence to add before submitting

- [ ] Screenshot of the three test runs
- [ ] Screenshot of Swagger UI at `/docs` showing the endpoints and the `X-API-Key` header
- [ ] Screenshot of an Express analytics response (REST Client), and of the FastAPI log line with the same request id
- [ ] Screenshot: stop FastAPI → the same Express request returns 503 `SERVICE_UNAVAILABLE`
- [ ] Screenshot of the benchmark table

## 7. Known limitations

- Analytics are computed on request (no cache yet). Caching and background refresh come in A07.
- One shared key, rotated by changing env vars on both services. No per-caller keys.
- Express sends at most 50,000 tasks per request. Larger organizations would need paging or a streamed export.
- Cycle time is created → done (no per-status time). There is no frontend chart yet; the data is available
  via the API.

## 8. How it works / how to change it / likely questions

**Change requests you may get:**
- *"OFF_TRACK at 20% overdue"* → `OFF_TRACK_OVERDUE_RATE = 0.2` in `metrics.py`; adjust the health test.
- *"Members can see analytics for their projects"* → add `MEMBER` to `analytics:read` in `permissions.ts`.
- *"Timeout 5 seconds"* → `ANALYTICS_TIMEOUT_MS=5000` in `backend/.env`.
- *"New metric: tasks per priority"* → add a function in `metrics.py`, a route in `routes.py`, and a test in both.

**Likely questions:**
- *Why not let FastAPI query the database?* Two services owning the same data means two places to enforce tenants
  and permissions. Here Express is the only gatekeeper, and FastAPI is pure computation.
- *What if FastAPI is down?* Express answers 503 within the timeout; the rest of the app keeps working. Tested.
- *How is the service protected?* A private network in production, plus the shared key checked in constant time.
  `/health` and `/ready` are the only routes without a key and reveal nothing.
- *Why does the service re-validate data that came from our own database?* Defense in depth: mismatched tenants or
  inconsistent rows get a 400 instead of silently producing wrong numbers.

## 9. Demo video script (3–5 min)

1. (40 s) Architecture: Express owns the data, FastAPI computes, shared package. Show `routes.py`.
2. (40 s) Swagger UI at `/docs`: call `/v1/analytics/summary` without a key (401), then with a key and a sample body.
3. (40 s) REST Client: Express project analytics as PM; show the FastAPI log line with the same request id.
4. (40 s) Stop FastAPI → same request returns 503 quickly; start it again → 200.
5. (40 s) Show validation: mixed organization → 400 with field details. Run the three test suites.
