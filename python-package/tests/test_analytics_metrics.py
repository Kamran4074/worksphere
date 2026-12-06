"""Analytics functions used by the FastAPI service (Assessment 06)."""

from datetime import UTC, date, datetime

from worksphere_reports import TaskState, TaskStatus, cycle_time, delivery, project_health, workload

AS_OF = date(2026, 12, 2)  # a Wednesday


def task(task_id, project="p1", status="TODO", assignee="maya", due=None, created="2026-11-01", done=None, deleted=False):
    return TaskState(
        task_id=task_id,
        organization_id="acme",
        project_id=project,
        status=TaskStatus(status),
        assignee_id=assignee,
        due_date=date.fromisoformat(due) if due else None,
        created_at=datetime.fromisoformat(created).replace(tzinfo=UTC),
        completed_at=datetime.fromisoformat(done).replace(tzinfo=UTC) if done else None,
        deleted=deleted,
    )


def test_project_health_statuses():
    tasks = [
        # p-ok: everything on time, nothing overdue
        task("a", "p-ok", "DONE", due="2026-11-20", done="2026-11-10"),
        task("b", "p-ok", "TODO", due="2026-12-20"),
        # p-risk: one overdue out of five open (20% < 25%)
        task("c", "p-risk", "TODO", due="2026-11-01"),
        *[task(f"r{i}", "p-risk", "IN_PROGRESS", due="2026-12-30") for i in range(4)],
        # p-off: two of three open tasks overdue
        task("d", "p-off", "TODO", due="2026-11-01"),
        task("e", "p-off", "TODO", due="2026-11-15"),
        task("f", "p-off", "TODO", due="2026-12-31"),
        # deleted tasks are ignored entirely
        task("g", "p-ok", "TODO", due="2026-01-01", deleted=True),
    ]
    rows = {r["project_id"]: r for r in project_health(tasks, AS_OF)}
    assert rows["p-ok"]["status"] == "ON_TRACK"
    assert rows["p-ok"]["completion_rate"] == 0.5
    assert rows["p-risk"]["status"] == "AT_RISK" and rows["p-risk"]["overdue_rate"] == 0.2
    assert rows["p-off"]["status"] == "OFF_TRACK" and rows["p-off"]["overdue_tasks"] == 2


def test_project_with_late_deliveries_is_at_risk():
    tasks = [task("a", status="DONE", due="2026-11-05", done="2026-11-10"), task("b", status="DONE", due="2026-11-20", done="2026-11-10")]
    [row] = project_health(tasks, AS_OF)
    assert row["on_time_rate"] == 0.5 and row["status"] == "AT_RISK"


def test_workload_counts_open_work_and_flags_overload():
    tasks = [task(f"m{i}", status="IN_PROGRESS") for i in range(9)]
    tasks += [task("l1", assignee="liam", status="IN_REVIEW", due="2026-11-01"), task("l2", assignee="liam", status="DONE")]
    tasks += [task("u1", assignee=None)]
    rows = workload(tasks, AS_OF)
    assert [r["assignee_id"] for r in rows] == ["maya", "liam", None]
    assert rows[0] | {} == {**rows[0], "open_tasks": 9, "in_progress": 9, "overloaded": True}
    assert rows[1]["open_tasks"] == 1 and rows[1]["overdue_tasks"] == 1 and rows[1]["overloaded"] is False
    assert rows[2]["overloaded"] is False  # unassigned work is never "overloaded"


def test_cycle_time_statistics():
    tasks = [task(str(d), status="DONE", created="2026-11-01", done=f"2026-11-{1 + d:02d}") for d in range(1, 11)]
    result = cycle_time(tasks + [task("open")])
    assert result == {"completed_tasks": 10, "avg_days": 5.5, "median_days": 5.0, "p90_days": 9.0}


def test_cycle_time_with_no_completed_tasks():
    assert cycle_time([task("a")])["avg_days"] is None


def test_delivery_groups_by_iso_week():
    tasks = [
        task("a", status="DONE", done="2026-11-30T10:00:00", due="2026-12-01"),  # Monday of this week
        task("b", status="DONE", done="2026-11-29T10:00:00", due="2026-11-20"),  # Sunday, previous week, late
        task("c", status="DONE", done="2026-06-01T10:00:00"),  # outside the window
    ]
    result = delivery(tasks, AS_OF, weeks=4)
    assert [w["week_start"] for w in result["weeks"]] == ["2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"]
    assert [w["completed"] for w in result["weeks"]] == [0, 0, 1, 1]
    assert result["completed_in_period"] == 2 and result["avg_per_week"] == 0.5
    assert result["on_time_rate"] == 0.5
