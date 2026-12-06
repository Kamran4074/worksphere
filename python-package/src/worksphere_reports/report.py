"""High-level entry point: read an export, compute the reports, write them to a folder."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import date
from pathlib import Path

from .metrics import Summary, overdue_tasks, productivity_by_user
from .models import ActivityEvent
from .readers import RowError, read_events
from .reducer import build_task_states
from .writers import ErrorLog, write_csv, write_json

PRODUCTIVITY_FIELDS = ["assignee_id", "completed_tasks", "open_tasks", "overdue_tasks", "avg_cycle_days", "on_time_rate"]
OVERDUE_FIELDS = ["task_id", "project_id", "assignee_id", "status", "due_date", "days_overdue"]


class StrictModeError(Exception):
    def __init__(self, error: RowError):
        super().__init__(f"line {error.line}: {error.message}")
        self.error = error


def process_file(
    input_path: str | Path,
    out_dir: str | Path,
    as_of: date,
    organization_id: str | None = None,
    formats: tuple[str, ...] = ("csv", "json"),
    strict: bool = False,
) -> dict:
    """Process one export file and write the reports. Returns the summary dict.

    Non-strict (default): invalid rows are skipped and listed in errors.csv.
    Strict: the first invalid row stops processing and raises StrictModeError; no reports are written.
    """
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    summary = Summary(as_of=as_of, organization_id=organization_id)
    errors = ErrorLog(None if strict else out / "errors.csv")

    def on_error(error: RowError) -> None:
        if strict:
            raise StrictModeError(error)
        errors.add(error.line, error.message)

    def counted(events: Iterator[ActivityEvent]) -> Iterator[ActivityEvent]:
        for event in events:
            summary.valid_events += 1
            if organization_id is None or event.organization_id == organization_id:
                summary.events_applied += 1
                yield event

    try:
        states = build_task_states(counted(read_events(input_path, on_error)))
    finally:
        errors.close()

    tasks = list(states.values())
    summary.invalid_rows = errors.count
    summary.rows_read = summary.valid_events + summary.invalid_rows
    summary.add_tasks(tasks)
    productivity = productivity_by_user(tasks, as_of)
    overdue = overdue_tasks(tasks, as_of)
    summary.extra["error_samples"] = errors.samples

    if "csv" in formats:
        write_csv(out / "productivity.csv", productivity, PRODUCTIVITY_FIELDS)
        write_csv(out / "overdue.csv", overdue, OVERDUE_FIELDS)
    if "json" in formats:
        write_json(out / "productivity.json", productivity)
        write_json(out / "overdue.json", overdue)
    result = summary.to_dict()
    write_json(out / "summary.json", result)
    return result
