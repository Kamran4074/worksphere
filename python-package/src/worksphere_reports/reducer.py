"""Turns a stream of events into one TaskState per task.

Memory grows with the number of TASKS, not the number of EVENTS: a 10 GB export of 50,000 tasks
needs about the same memory as a 10 MB export of the same tasks.

Two properties make the result trustworthy for real exports:
- Order does not matter. Each field keeps the timestamp it was set at, and an older event never
  overwrites a newer value ("last write wins" by occurred_at).
- Duplicates do not matter. Applying the same event twice gives the same state, so a retried or
  re-exported row cannot double-count anything.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import datetime

from .models import ActivityEvent, TaskState, TaskStatus


def _newer(event_at: datetime, field_at: datetime | None) -> bool:
    return field_at is None or event_at >= field_at


def apply_event(state: TaskState, event: ActivityEvent) -> None:
    at = event.occurred_at

    if event.action == "task.created":
        state.created_at = at if state.created_at is None else min(state.created_at, at)
        # "created" also carries the initial values; later events win over them.
        if event.assignee_id is not None and state.assignee_at is None:
            state.assignee_id, state.assignee_at = event.assignee_id, at
        if event.due_date is not None and state.due_date_at is None:
            state.due_date, state.due_date_at = event.due_date, at

    if event.action in ("task.created", "task.status_changed") and _newer(at, state.status_at):
        state.status, state.status_at = event.status or TaskStatus.TODO, at
        state.completed_at = at if state.status == TaskStatus.DONE else None

    elif event.action == "task.assigned" and _newer(at, state.assignee_at):
        state.assignee_id, state.assignee_at = event.assignee_id, at

    elif event.action == "task.due_date_changed" and _newer(at, state.due_date_at):
        state.due_date, state.due_date_at = event.due_date, at

    elif event.action == "task.deleted":
        state.deleted = True


def build_task_states(events: Iterable[ActivityEvent], organization_id: str | None = None) -> dict[str, TaskState]:
    """Apply every event (optionally only one organization's) and return the final state per task."""
    states: dict[str, TaskState] = {}
    for event in events:
        if organization_id is not None and event.organization_id != organization_id:
            continue
        state = states.get(event.task_id)
        if state is None:
            state = states[event.task_id] = TaskState(event.task_id, event.organization_id, event.project_id)
        apply_event(state, event)
    return states
