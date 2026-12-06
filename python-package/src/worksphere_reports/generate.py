"""Synthetic export generator (for samples, tests and the benchmark). No real data is used."""

from __future__ import annotations

import csv
import json
import random
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from .models import EXPORT_FIELDS

STATUS_FLOW = ["IN_PROGRESS", "IN_REVIEW", "DONE"]


def generate_events(events: int, tasks: int, seed: int = 42, organizations: int = 2, users: int = 12):
    """Yield ``events`` synthetic export rows spread over ``tasks`` tasks (streamed, not built in memory)."""
    rng = random.Random(seed)
    start = datetime(2026, 9, 1, 9, 0, tzinfo=UTC)
    progress = [0] * tasks  # index into STATUS_FLOW per task — memory is O(tasks)
    created = [False] * tasks

    for n in range(events):
        t = rng.randrange(tasks)
        org = f"org-{t % organizations + 1}"
        project = f"{org}-project-{t % 5 + 1}"
        actor = f"user-{rng.randrange(users) + 1}"
        at = start + timedelta(minutes=n * 3 + rng.randrange(3))
        row = {
            "event_id": f"evt-{n + 1}",
            "organization_id": org,
            "project_id": project,
            "task_id": f"task-{t + 1}",
            "actor_id": actor,
            "occurred_at": at.isoformat().replace("+00:00", "Z"),
            "status": "",
            "assignee_id": "",
            "due_date": "",
        }
        if not created[t]:
            created[t] = True
            due = date(2026, 9, 1) + timedelta(days=rng.randrange(14, 120))
            row |= {"action": "task.created", "status": "TODO", "assignee_id": f"user-{rng.randrange(users) + 1}",
                    "due_date": due.isoformat()}
        else:
            kind = rng.random()
            if kind < 0.45 and progress[t] < len(STATUS_FLOW):
                row |= {"action": "task.status_changed", "status": STATUS_FLOW[progress[t]]}
                progress[t] += 1
            elif kind < 0.75:
                row |= {"action": "task.assigned", "assignee_id": f"user-{rng.randrange(users) + 1}"}
            else:
                due = date(2026, 9, 1) + timedelta(days=rng.randrange(14, 120))
                row |= {"action": "task.due_date_changed", "due_date": due.isoformat()}
        yield row


def write_events(path: str | Path, events: int, tasks: int, seed: int = 42) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    rows = generate_events(events, tasks, seed)
    if path.suffix.lower() == ".csv":
        with path.open("w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=EXPORT_FIELDS)
            writer.writeheader()
            writer.writerows(rows)
    else:
        with path.open("w", encoding="utf-8") as f:
            for row in rows:
                f.write(json.dumps(row) + "\n")
    return path
