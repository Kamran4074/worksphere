"""Report calculations. Every function takes task states and returns plain dicts/lists (easy to
write as CSV or JSON, and easy to return from an API)."""

from __future__ import annotations

import math
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date, timedelta

from .models import TaskState

SECONDS_PER_DAY = 86_400


def cycle_days(task: TaskState) -> float | None:
    """Days from creation to completion (None if not completed or creation time unknown)."""
    if not task.is_completed or task.created_at is None or task.completed_at is None:
        return None
    return max(0.0, (task.completed_at - task.created_at).total_seconds() / SECONDS_PER_DAY)


def completed_on_time(task: TaskState) -> bool | None:
    """True/False for completed tasks with a due date; None when it does not apply."""
    if not task.is_completed or task.due_date is None or task.completed_at is None:
        return None
    return task.completed_at.date() <= task.due_date


@dataclass
class _UserTotals:
    completed: int = 0
    open: int = 0
    overdue: int = 0
    cycle_days_sum: float = 0.0
    cycle_days_count: int = 0
    on_time: int = 0
    with_due_date: int = 0


def productivity_by_user(tasks: Iterable[TaskState], as_of: date) -> list[dict]:
    """Per assignee: completed/open/overdue tasks, average cycle time and on-time rate.

    Unassigned tasks are grouped under ``assignee_id = None``.
    """
    totals: dict[str | None, _UserTotals] = {}
    for task in tasks:
        if task.deleted:
            continue
        t = totals.setdefault(task.assignee_id, _UserTotals())
        if task.is_completed:
            t.completed += 1
            days = cycle_days(task)
            if days is not None:
                t.cycle_days_sum += days
                t.cycle_days_count += 1
            on_time = completed_on_time(task)
            if on_time is not None:
                t.with_due_date += 1
                t.on_time += on_time
        else:
            t.open += 1
            t.overdue += task.is_overdue(as_of)

    rows = [
        {
            "assignee_id": assignee,
            "completed_tasks": t.completed,
            "open_tasks": t.open,
            "overdue_tasks": t.overdue,
            "avg_cycle_days": round(t.cycle_days_sum / t.cycle_days_count, 2) if t.cycle_days_count else None,
            "on_time_rate": round(t.on_time / t.with_due_date, 3) if t.with_due_date else None,
        }
        for assignee, t in totals.items()
    ]
    # Most productive first; unassigned last.
    rows.sort(key=lambda r: (r["assignee_id"] is None, -r["completed_tasks"], r["assignee_id"] or ""))
    return rows


def overdue_tasks(tasks: Iterable[TaskState], as_of: date) -> list[dict]:
    """Open tasks whose due date has passed, most overdue first."""
    rows = [
        {
            "task_id": t.task_id,
            "project_id": t.project_id,
            "assignee_id": t.assignee_id,
            "status": t.status.value,
            "due_date": t.due_date.isoformat(),
            "days_overdue": (as_of - t.due_date).days,
        }
        for t in tasks
        if t.is_overdue(as_of) and t.due_date is not None
    ]
    rows.sort(key=lambda r: (-r["days_overdue"], r["task_id"]))
    return rows


@dataclass
class Summary:
    as_of: date
    organization_id: str | None
    rows_read: int = 0
    valid_events: int = 0
    events_applied: int = 0  # valid events of the selected organization
    invalid_rows: int = 0
    tasks: int = 0
    open_tasks: int = 0
    completed_tasks: int = 0
    deleted_tasks: int = 0
    overdue_tasks: int = 0
    extra: dict = field(default_factory=dict)

    def add_tasks(self, tasks: Iterable[TaskState]) -> None:
        for t in tasks:
            self.tasks += 1
            self.deleted_tasks += t.deleted
            self.completed_tasks += t.is_completed
            self.open_tasks += t.is_open
            self.overdue_tasks += t.is_overdue(self.as_of)

    def to_dict(self) -> dict:
        return {
            "as_of": self.as_of.isoformat(),
            "organization_id": self.organization_id,
            "rows_read": self.rows_read,
            "valid_events": self.valid_events,
            "events_applied": self.events_applied,
            "invalid_rows": self.invalid_rows,
            "tasks": self.tasks,
            "open_tasks": self.open_tasks,
            "completed_tasks": self.completed_tasks,
            "deleted_tasks": self.deleted_tasks,
            "overdue_tasks": self.overdue_tasks,
            **self.extra,
        }


# ---------------------------------------------------------------------------------------------
# Analytics used by the FastAPI service (Assessment 06)
# ---------------------------------------------------------------------------------------------

# Health rules, in one place so they are easy to explain and to change.
OFF_TRACK_OVERDUE_RATE = 0.25  # a quarter or more of the open work is overdue
AT_RISK_ON_TIME_RATE = 0.8  # fewer than 80% of tasks were delivered on time
OVERLOADED_OPEN_TASKS = 8  # an assignee with more open tasks than this is flagged


def _rate(part: int, whole: int) -> float | None:
    return round(part / whole, 3) if whole else None


def project_health(tasks: Iterable[TaskState], as_of: date) -> list[dict]:
    """Per project: progress, overdue work, on-time delivery and a simple health status.

    OFF_TRACK: overdue / open >= 25%.   AT_RISK: any overdue task, or on-time rate below 80%.
    ON_TRACK: otherwise. Only projects that have tasks appear in the result.
    """
    per_project: dict[str, dict] = {}
    for t in tasks:
        if t.deleted:
            continue
        p = per_project.setdefault(t.project_id, {"total": 0, "completed": 0, "open": 0, "overdue": 0, "on_time": 0, "with_due": 0})
        p["total"] += 1
        if t.is_completed:
            p["completed"] += 1
            on_time = completed_on_time(t)
            if on_time is not None:
                p["with_due"] += 1
                p["on_time"] += on_time
        else:
            p["open"] += 1
            p["overdue"] += t.is_overdue(as_of)

    rows = []
    for project_id, p in sorted(per_project.items()):
        overdue_rate = _rate(p["overdue"], p["open"]) or 0.0
        on_time_rate = _rate(p["on_time"], p["with_due"])
        if overdue_rate >= OFF_TRACK_OVERDUE_RATE:
            status = "OFF_TRACK"
        elif p["overdue"] > 0 or (on_time_rate is not None and on_time_rate < AT_RISK_ON_TIME_RATE):
            status = "AT_RISK"
        else:
            status = "ON_TRACK"
        rows.append({
            "project_id": project_id,
            "status": status,
            "total_tasks": p["total"],
            "completed_tasks": p["completed"],
            "open_tasks": p["open"],
            "overdue_tasks": p["overdue"],
            "completion_rate": _rate(p["completed"], p["total"]),
            "overdue_rate": overdue_rate,
            "on_time_rate": on_time_rate,
        })
    return rows


def workload(tasks: Iterable[TaskState], as_of: date, overloaded_above: int = OVERLOADED_OPEN_TASKS) -> list[dict]:
    """Open work per assignee by status, with an 'overloaded' flag. Busiest first."""
    per_user: dict[str | None, dict] = {}
    for t in tasks:
        if not t.is_open:
            continue
        u = per_user.setdefault(t.assignee_id, {"TODO": 0, "IN_PROGRESS": 0, "IN_REVIEW": 0, "overdue": 0})
        u[t.status.value] += 1
        u["overdue"] += t.is_overdue(as_of)

    rows = []
    for assignee, u in per_user.items():
        open_tasks = u["TODO"] + u["IN_PROGRESS"] + u["IN_REVIEW"]
        rows.append({
            "assignee_id": assignee,
            "open_tasks": open_tasks,
            "todo": u["TODO"],
            "in_progress": u["IN_PROGRESS"],
            "in_review": u["IN_REVIEW"],
            "overdue_tasks": u["overdue"],
            "overloaded": assignee is not None and open_tasks > overloaded_above,
        })
    rows.sort(key=lambda r: (r["assignee_id"] is None, -r["open_tasks"], r["assignee_id"] or ""))
    return rows


def cycle_time(tasks: Iterable[TaskState]) -> dict:
    """Created → done, in days, over completed tasks: count, average, median and 90th percentile."""
    durations = sorted(d for t in tasks if (d := cycle_days(t)) is not None)
    if not durations:
        return {"completed_tasks": 0, "avg_days": None, "median_days": None, "p90_days": None}

    def percentile(p: float) -> float:
        # nearest-rank percentile: simple, and the value is always a real observation
        index = max(0, math.ceil(p * len(durations)) - 1)
        return round(durations[index], 2)

    return {
        "completed_tasks": len(durations),
        "avg_days": round(sum(durations) / len(durations), 2),
        "median_days": percentile(0.5),
        "p90_days": percentile(0.9),
    }


def delivery(tasks: Iterable[TaskState], as_of: date, weeks: int = 8) -> dict:
    """Tasks completed per ISO week for the last ``weeks`` weeks (oldest first), plus on-time rate."""
    this_monday = as_of - timedelta(days=as_of.weekday())
    starts = [this_monday - timedelta(weeks=i) for i in range(weeks - 1, -1, -1)]
    counts = dict.fromkeys(starts, 0)
    on_time = with_due = 0
    for t in tasks:
        if not t.is_completed or t.completed_at is None:
            continue
        done = t.completed_at.date()
        week = done - timedelta(days=done.weekday())
        if week in counts:
            counts[week] += 1
        result = completed_on_time(t)
        if result is not None:
            with_due += 1
            on_time += result

    series = [{"week_start": w.isoformat(), "completed": c} for w, c in counts.items()]
    total = sum(counts.values())
    return {
        "weeks": series,
        "completed_in_period": total,
        "avg_per_week": round(total / weeks, 2),
        "on_time_rate": _rate(on_time, with_due),
    }
