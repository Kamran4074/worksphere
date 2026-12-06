"""Request validation. Everything Express sends is checked here before any calculation runs."""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from worksphere_reports import TaskState, TaskStatus

Id = Annotated[str, Field(min_length=1, max_length=64)]

# Hard upper bound for the schema; the configurable limit (ANALYTICS_MAX_TASKS) is checked in the route.
SCHEMA_MAX_TASKS = 500_000


class TaskSnapshot(BaseModel):
    """The current state of one task, as stored by Express."""

    model_config = ConfigDict(extra="forbid")

    id: Id
    organization_id: Id
    project_id: Id
    status: TaskStatus
    assignee_id: Id | None = None
    due_date: date | None = None
    created_at: datetime
    completed_at: datetime | None = None

    @field_validator("created_at", "completed_at")
    @classmethod
    def to_utc(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)

    @model_validator(mode="after")
    def consistent_completion(self) -> TaskSnapshot:
        # Same rule as the database CHECK constraint: completed_at is set exactly when status is DONE.
        if (self.status == TaskStatus.DONE) != (self.completed_at is not None):
            raise ValueError("completed_at must be set if and only if status is DONE")
        if self.completed_at is not None and self.completed_at < self.created_at:
            raise ValueError("completed_at cannot be before created_at")
        return self

    def to_state(self) -> TaskState:
        return TaskState(
            task_id=self.id,
            organization_id=self.organization_id,
            project_id=self.project_id,
            status=self.status,
            assignee_id=self.assignee_id,
            due_date=self.due_date,
            created_at=self.created_at,
            completed_at=self.completed_at,
        )


class AnalyticsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    organization_id: Id
    as_of: date
    tasks: list[TaskSnapshot] = Field(max_length=SCHEMA_MAX_TASKS)
    weeks: int = Field(default=8, ge=1, le=52, description="delivery: number of weeks to report")
    overloaded_above: int = Field(default=8, ge=1, le=1000, description="workload: open tasks before 'overloaded'")

    @model_validator(mode="after")
    def one_tenant_and_unique_ids(self) -> AnalyticsRequest:
        seen: set[str] = set()
        for i, t in enumerate(self.tasks):
            # Defense in depth: a request must never mix organizations.
            if t.organization_id != self.organization_id:
                raise ValueError(f"tasks[{i}] belongs to a different organization")
            if t.id in seen:
                raise ValueError(f"tasks[{i}] duplicate task id")
            seen.add(t.id)
        return self

    def states(self) -> list[TaskState]:
        return [t.to_state() for t in self.tasks]
