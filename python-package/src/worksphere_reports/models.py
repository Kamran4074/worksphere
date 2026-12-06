"""Data shapes used by the package.

ActivityEvent = one row of a task-activity export (validated with Pydantic).
TaskState     = what we know about one task after applying its events.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime
from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class TaskStatus(StrEnum):
    TODO = "TODO"
    IN_PROGRESS = "IN_PROGRESS"
    IN_REVIEW = "IN_REVIEW"
    DONE = "DONE"


Action = Literal["task.created", "task.status_changed", "task.assigned", "task.due_date_changed", "task.deleted"]
Id = Annotated[str, Field(min_length=1, max_length=64)]

# Columns of an export file, in this order (also the CSV header).
EXPORT_FIELDS = [
    "event_id",
    "organization_id",
    "project_id",
    "task_id",
    "actor_id",
    "action",
    "occurred_at",
    "status",
    "assignee_id",
    "due_date",
]


class ActivityEvent(BaseModel):
    """One validated export row. Unknown columns are ignored; missing or malformed ones are errors."""

    model_config = ConfigDict(frozen=True, extra="ignore", str_strip_whitespace=True)

    event_id: Id
    organization_id: Id
    project_id: Id
    task_id: Id
    actor_id: Id | None = None
    action: Action
    occurred_at: datetime
    status: TaskStatus | None = None
    assignee_id: Id | None = None
    due_date: date | None = None

    @field_validator("actor_id", "status", "assignee_id", "due_date", mode="before")
    @classmethod
    def empty_is_none(cls, value: object) -> object:
        # CSV has no null: an empty cell means "no value".
        return None if value == "" else value

    @field_validator("occurred_at")
    @classmethod
    def assume_utc(cls, value: datetime) -> datetime:
        # Exports are written in UTC; a timestamp without an offset is treated as UTC.
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)

    @model_validator(mode="after")
    def status_required_for_status_events(self) -> ActivityEvent:
        if self.action in ("task.created", "task.status_changed") and self.status is None:
            raise ValueError(f"status is required for {self.action}")
        return self


@dataclass
class TaskState:
    """Current state of one task. Each field remembers when it was last set (for out-of-order events)."""

    task_id: str
    organization_id: str
    project_id: str
    status: TaskStatus = TaskStatus.TODO
    assignee_id: str | None = None
    due_date: date | None = None
    created_at: datetime | None = None
    completed_at: datetime | None = None
    deleted: bool = False
    status_at: datetime | None = None
    assignee_at: datetime | None = None
    due_date_at: datetime | None = None

    @property
    def is_open(self) -> bool:
        return not self.deleted and self.status != TaskStatus.DONE

    @property
    def is_completed(self) -> bool:
        return not self.deleted and self.status == TaskStatus.DONE

    def is_overdue(self, as_of: date) -> bool:
        """Open and the due date has passed. A task due *today* is not overdue yet."""
        return self.is_open and self.due_date is not None and self.due_date < as_of
