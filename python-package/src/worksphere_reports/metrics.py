"""Report calculations. Every function takes task states and returns plain dicts/lists (easy to
write as CSV or JSON, and easy to return from an API)."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date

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
