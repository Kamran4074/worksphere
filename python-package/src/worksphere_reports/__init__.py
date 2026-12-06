"""worksphere_reports — stream WorkSphere task-activity exports into productivity and overdue reports.

Public API (also used by the FastAPI analytics service):
"""

from .metrics import (
    Summary,
    completed_on_time,
    cycle_days,
    cycle_time,
    delivery,
    overdue_tasks,
    productivity_by_user,
    project_health,
    workload,
)
from .models import ActivityEvent, TaskState, TaskStatus
from .readers import InputError, RowError, read_events
from .reducer import apply_event, build_task_states
from .report import StrictModeError, process_file

__all__ = [
    "ActivityEvent",
    "InputError",
    "RowError",
    "StrictModeError",
    "Summary",
    "TaskState",
    "TaskStatus",
    "apply_event",
    "build_task_states",
    "completed_on_time",
    "cycle_days",
    "cycle_time",
    "delivery",
    "overdue_tasks",
    "process_file",
    "productivity_by_user",
    "project_health",
    "read_events",
    "workload",
]
