import json
from pathlib import Path

import pytest

SAMPLES = Path(__file__).resolve().parent.parent / "samples"


@pytest.fixture
def sample_jsonl() -> Path:
    return SAMPLES / "activity-sample.jsonl"


@pytest.fixture
def write_jsonl(tmp_path: Path):
    """Write a list of dicts (or raw strings) as a .jsonl file and return its path."""

    def _write(rows: list, name: str = "export.jsonl") -> Path:
        path = tmp_path / name
        with path.open("w", encoding="utf-8") as f:
            for row in rows:
                f.write((row if isinstance(row, str) else json.dumps(row)) + "\n")
        return path

    return _write


def event(**overrides) -> dict:
    """A valid 'task.created' row; override any field."""
    row = {
        "event_id": "e1",
        "organization_id": "acme",
        "project_id": "p1",
        "task_id": "t1",
        "actor_id": "u1",
        "action": "task.created",
        "occurred_at": "2026-11-01T09:00:00Z",
        "status": "TODO",
        "assignee_id": "maya",
        "due_date": "2026-11-10",
    }
    row.update(overrides)
    return row
