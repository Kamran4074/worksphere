from conftest import payload, snapshot

ENDPOINTS = ["project-health", "workload", "cycle-time", "delivery", "summary"]

TASKS = [
    snapshot(id="t1", status="DONE", due_date="2026-11-20", completed_at="2026-11-11T09:00:00Z"),
    snapshot(id="t2", status="IN_PROGRESS", due_date="2026-11-25"),  # overdue on 2026-12-02
    snapshot(id="t3", status="TODO", assignee_id="liam", due_date="2026-12-20"),
    snapshot(id="t4", project_id="p2", status="IN_REVIEW", assignee_id=None, due_date=None),
]


# --- success paths -----------------------------------------------------------------------------

def test_project_health(client, auth):
    res = client.post("/v1/analytics/project-health", json=payload(TASKS), headers=auth)
    assert res.status_code == 200
    rows = {r["project_id"]: r for r in res.json()["data"]}
    # p1: 1 of 2 open tasks overdue (50% >= 25%) -> OFF_TRACK
    assert rows["p1"]["status"] == "OFF_TRACK" and rows["p1"]["overdue_tasks"] == 1
    assert rows["p2"]["status"] == "ON_TRACK"
    assert res.json()["meta"] | {} == {**res.json()["meta"], "organizationId": "acme", "taskCount": 4}


def test_workload(client, auth):
    res = client.post("/v1/analytics/workload", json=payload(TASKS, overloaded_above=1), headers=auth)
    rows = {r["assignee_id"]: r for r in res.json()["data"]}
    assert rows["maya"]["open_tasks"] == 1 and rows["maya"]["overdue_tasks"] == 1
    assert rows[None]["in_review"] == 1


def test_cycle_time(client, auth):
    data = client.post("/v1/analytics/cycle-time", json=payload(TASKS), headers=auth).json()["data"]
    assert data == {"completed_tasks": 1, "avg_days": 10.0, "median_days": 10.0, "p90_days": 10.0}


def test_delivery(client, auth):
    data = client.post("/v1/analytics/delivery", json=payload(TASKS, weeks=4), headers=auth).json()["data"]
    assert [w["completed"] for w in data["weeks"]] == [1, 0, 0, 0]
    assert data["on_time_rate"] == 1.0


def test_summary_contains_all_four(client, auth):
    data = client.post("/v1/analytics/summary", json=payload(TASKS), headers=auth).json()["data"]
    assert set(data) == {"projectHealth", "workload", "cycleTime", "delivery"}


def test_empty_task_list_is_valid(client, auth):
    res = client.post("/v1/analytics/summary", json=payload([]), headers=auth)
    assert res.status_code == 200
    assert res.json()["data"]["projectHealth"] == []


# --- authentication ----------------------------------------------------------------------------

def test_every_analytics_endpoint_requires_the_api_key(client):
    for name in ENDPOINTS:
        res = client.post(f"/v1/analytics/{name}", json=payload(TASKS))
        assert res.status_code == 401, name
        assert res.json()["error"]["code"] == "UNAUTHENTICATED"


def test_wrong_api_key_is_rejected(client):
    res = client.post("/v1/analytics/summary", json=payload(TASKS), headers={"X-API-Key": "x" * 40})
    assert res.status_code == 401


def test_auth_is_checked_before_validation(client):
    """An unauthenticated caller learns nothing about the payload format."""
    res = client.post("/v1/analytics/summary", json={"nonsense": True})
    assert res.status_code == 401


# --- validation --------------------------------------------------------------------------------

def test_mixed_organizations_are_rejected(client, auth):
    res = client.post("/v1/analytics/summary", json=payload([snapshot(), snapshot(id="t2", organization_id="globex")]), headers=auth)
    assert res.status_code == 400
    assert "different organization" in res.json()["error"]["details"][0]["message"]


def test_duplicate_task_ids_are_rejected(client, auth):
    res = client.post("/v1/analytics/summary", json=payload([snapshot(), snapshot()]), headers=auth)
    assert res.status_code == 400


def test_done_without_completed_at_is_rejected(client, auth):
    res = client.post("/v1/analytics/summary", json=payload([snapshot(status="DONE")]), headers=auth)
    assert res.status_code == 400
    assert "completed_at" in res.json()["error"]["details"][0]["message"]


def test_completed_before_created_is_rejected(client, auth):
    bad = snapshot(status="DONE", created_at="2026-11-10T00:00:00Z", completed_at="2026-11-01T00:00:00Z")
    assert client.post("/v1/analytics/summary", json=payload([bad]), headers=auth).status_code == 400


def test_field_errors_point_at_the_field(client, auth):
    res = client.post("/v1/analytics/summary", json=payload([snapshot(status="BLOCKED")], as_of="tomorrow"), headers=auth)
    body = res.json()["error"]
    assert res.status_code == 400 and body["code"] == "VALIDATION_ERROR"
    fields = {d["field"] for d in body["details"]}
    assert {"as_of", "tasks.0.status"} <= fields


def test_unknown_fields_are_rejected(client, auth):
    res = client.post("/v1/analytics/summary", json=payload(TASKS, password="x"), headers=auth)
    assert res.status_code == 400


def test_out_of_range_options(client, auth):
    assert client.post("/v1/analytics/delivery", json=payload(TASKS, weeks=0), headers=auth).status_code == 400
    assert client.post("/v1/analytics/delivery", json=payload(TASKS, weeks=53), headers=auth).status_code == 400


def test_too_many_tasks_returns_413(client, auth):
    tasks = [snapshot(id=f"t{i}") for i in range(1001)]  # test limit is 1000
    res = client.post("/v1/analytics/summary", json=payload(tasks), headers=auth)
    assert res.status_code == 413 and res.json()["error"]["code"] == "PAYLOAD_TOO_LARGE"


def test_malformed_json(client, auth):
    res = client.post("/v1/analytics/summary", content=b"{not json", headers={**auth, "Content-Type": "application/json"})
    assert res.status_code == 400
    assert "Traceback" not in res.text


# --- operations --------------------------------------------------------------------------------

def test_health_and_ready_need_no_key(client):
    assert client.get("/health").json() == {"status": "ok"}
    assert client.get("/ready").json()["status"] == "ready"


def test_request_id_is_propagated(client, auth):
    res = client.post("/v1/analytics/cycle-time", json=payload([]), headers={**auth, "X-Request-Id": "abc-123"})
    assert res.headers["X-Request-Id"] == "abc-123"
    assert client.get("/health").headers["X-Request-Id"]  # generated when missing


def test_unexpected_errors_are_safe_500s(client, auth, monkeypatch):
    import app.routes

    def boom(*_args, **_kwargs):
        raise RuntimeError("secret internal detail")

    monkeypatch.setattr(app.routes, "cycle_time", boom)
    res = client.post("/v1/analytics/cycle-time", json=payload([]), headers=auth)
    assert res.status_code == 500
    assert res.json()["error"] == {"code": "INTERNAL_ERROR", "message": "Something went wrong", "requestId": res.headers["X-Request-Id"]}
    assert "secret internal detail" not in res.text


def test_unknown_route_uses_the_error_format(client):
    res = client.get("/nope")
    assert res.status_code == 404 and res.json()["error"]["code"] == "NOT_FOUND"
