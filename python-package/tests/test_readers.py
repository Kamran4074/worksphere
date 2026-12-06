import pytest
from conftest import event

from worksphere_reports import InputError, read_events
from worksphere_reports.generate import write_events


def collect(path):
    errors = []
    events = list(read_events(path, errors.append))
    return events, errors


def test_reads_valid_jsonl(write_jsonl):
    events, errors = collect(write_jsonl([event(), event(event_id="e2", task_id="t2")]))
    assert [e.task_id for e in events] == ["t1", "t2"]
    assert errors == []


def test_csv_and_jsonl_give_the_same_events(tmp_path):
    csv_events, _ = collect(write_events(tmp_path / "a.csv", events=300, tasks=40))
    jsonl_events, _ = collect(write_events(tmp_path / "a.jsonl", events=300, tasks=40))
    assert csv_events == jsonl_events
    assert len(csv_events) == 300


def test_csv_empty_cells_become_none(tmp_path):
    path = tmp_path / "x.csv"
    path.write_text(
        "event_id,organization_id,project_id,task_id,actor_id,action,occurred_at,status,assignee_id,due_date\n"
        "e1,acme,p1,t1,,task.assigned,2026-11-01T09:00:00Z,,,\n",
        encoding="utf-8",
    )
    [e], _ = collect(path)
    assert e.assignee_id is None and e.actor_id is None and e.due_date is None


def test_timestamps_without_offset_are_utc(write_jsonl):
    [e], _ = collect(write_jsonl([event(occurred_at="2026-11-01T09:00:00")]))
    assert e.occurred_at.utcoffset().total_seconds() == 0


@pytest.mark.parametrize(
    "row, expected",
    [
        (event(action="task.flagged"), "action"),
        (event(occurred_at="yesterday"), "occurred_at"),
        (event(due_date="2026-13-40"), "due_date"),
        (event(status="BLOCKED"), "status"),
        (event(action="task.status_changed", status=None), "status is required"),
        ({k: v for k, v in event().items() if k != "task_id"}, "task_id"),
        (event(task_id=""), "task_id"),
    ],
)
def test_invalid_rows_are_reported_with_line_and_field(write_jsonl, row, expected):
    events, errors = collect(write_jsonl([event(event_id="ok"), row]))
    assert len(events) == 1
    assert errors[0].line == 2
    assert expected in errors[0].message


def test_broken_json_and_non_objects_do_not_stop_processing(write_jsonl):
    events, errors = collect(write_jsonl(['{"event_id": "x"', "[1, 2]", "", event()]))
    assert len(events) == 1
    assert [e.line for e in errors] == [1, 2]
    assert "invalid JSON" in errors[0].message


def test_missing_file_is_a_clean_error(tmp_path):
    with pytest.raises(InputError, match="not found"):
        list(read_events(tmp_path / "nope.jsonl"))


def test_unsupported_extension(tmp_path):
    path = tmp_path / "export.xlsx"
    path.write_text("x")
    with pytest.raises(InputError, match="unsupported"):
        list(read_events(path))


def test_csv_without_required_columns(tmp_path):
    path = tmp_path / "x.csv"
    path.write_text("event_id,task_id\ne1,t1\n", encoding="utf-8")
    with pytest.raises(InputError, match="missing columns"):
        list(read_events(path))


def test_non_utf8_file(tmp_path):
    path = tmp_path / "x.jsonl"
    path.write_bytes(b"\xff\xfe\x00broken")
    with pytest.raises(InputError, match="UTF-8"):
        list(read_events(path))


def test_reader_is_lazy(write_jsonl):
    """The generator reads rows one at a time; nothing is read until we ask for it."""
    stream = read_events(write_jsonl([event(event_id=f"e{i}") for i in range(3)]))
    assert next(stream).event_id == "e0"
