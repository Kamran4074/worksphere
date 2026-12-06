import random
from datetime import date

from conftest import event

from worksphere_reports import (
    ActivityEvent,
    TaskStatus,
    build_task_states,
    cycle_days,
    overdue_tasks,
    productivity_by_user,
)


def states(*rows):
    return build_task_states(ActivityEvent.model_validate(r) for r in rows)


def test_status_flow_and_completion():
    s = states(
        event(),
        event(event_id="e2", action="task.status_changed", status="IN_PROGRESS", occurred_at="2026-11-02T09:00:00Z"),
        event(event_id="e3", action="task.status_changed", status="DONE", occurred_at="2026-11-04T21:00:00Z"),
    )["t1"]
    assert s.status == TaskStatus.DONE
    assert cycle_days(s) == 3.5


def test_reopened_task_is_no_longer_completed():
    s = states(
        event(),
        event(event_id="e2", action="task.status_changed", status="DONE", occurred_at="2026-11-02T09:00:00Z"),
        event(event_id="e3", action="task.status_changed", status="IN_PROGRESS", occurred_at="2026-11-03T09:00:00Z"),
    )["t1"]
    assert s.is_open and s.completed_at is None


def test_events_in_any_order_give_the_same_result():
    rows = [
        event(),
        event(event_id="e2", action="task.assigned", assignee_id="liam", occurred_at="2026-11-02T09:00:00Z"),
        event(event_id="e3", action="task.status_changed", status="DONE", occurred_at="2026-11-03T09:00:00Z"),
        event(event_id="e4", action="task.due_date_changed", due_date="2026-12-01", occurred_at="2026-11-02T10:00:00Z"),
        event(event_id="e5", action="task.assigned", assignee_id="zoe", occurred_at="2026-11-01T12:00:00Z"),
    ]
    expected = states(*rows)["t1"]
    for seed in range(5):
        shuffled = rows[:]
        random.Random(seed).shuffle(shuffled)
        assert states(*shuffled)["t1"] == expected
    assert expected.assignee_id == "liam"  # the newest assignment wins, not the last row in the file
    assert expected.due_date == date(2026, 12, 1)


def test_duplicate_events_do_not_double_count():
    done = event(event_id="e2", action="task.status_changed", status="DONE", occurred_at="2026-11-02T09:00:00Z")
    once = productivity_by_user(states(event(), done).values(), date(2026, 12, 1))
    twice = productivity_by_user(states(event(), done, done, event()).values(), date(2026, 12, 1))
    assert once == twice
    assert once[0]["completed_tasks"] == 1


def test_overdue_boundary_due_today_is_not_overdue():
    s = states(event(due_date="2026-11-10"))
    assert overdue_tasks(s.values(), date(2026, 11, 10)) == []
    [row] = overdue_tasks(s.values(), date(2026, 11, 11))
    assert row["days_overdue"] == 1


def test_done_and_deleted_tasks_are_never_overdue():
    s = states(
        event(task_id="done"),
        event(event_id="e2", task_id="done", action="task.status_changed", status="DONE", occurred_at="2026-11-20T09:00:00Z"),
        event(event_id="e3", task_id="gone"),
        event(event_id="e4", task_id="gone", action="task.deleted", occurred_at="2026-11-02T09:00:00Z"),
    )
    assert overdue_tasks(s.values(), date(2026, 12, 1)) == []


def test_task_without_due_date_is_not_overdue():
    s = states(event(due_date=None))
    assert overdue_tasks(s.values(), date(2030, 1, 1)) == []


def test_organization_filter_keeps_tenants_apart():
    rows = [event(task_id="a1"), event(event_id="e2", task_id="g1", organization_id="globex")]
    acme = build_task_states((ActivityEvent.model_validate(r) for r in rows), organization_id="acme")
    assert list(acme) == ["a1"]


def test_productivity_on_the_sample_file(sample_jsonl):
    from worksphere_reports import read_events

    s = build_task_states(read_events(sample_jsonl), organization_id="acme")
    rows = {r["assignee_id"]: r for r in productivity_by_user(s.values(), date(2026, 12, 1))}
    assert rows["maya"] == {
        "assignee_id": "maya", "completed_tasks": 1, "open_tasks": 0, "overdue_tasks": 0,
        "avg_cycle_days": 4.0, "on_time_rate": 1.0,
    }
    assert rows["liam"]["completed_tasks"] == 1 and rows["liam"]["overdue_tasks"] == 1
    assert rows["liam"]["on_time_rate"] == 0.0  # t3 finished after its due date
    assert rows[None]["open_tasks"] == 1  # unassigned task t4; deleted t5 is excluded
