import csv
import json

import pytest

from conftest import event

from worksphere_reports.cli import main


def test_process_writes_all_reports(sample_jsonl, tmp_path, capsys):
    out = tmp_path / "reports"
    code = main(["process", str(sample_jsonl), "--out", str(out), "--as-of", "2026-12-01", "--organization", "acme"])

    assert code == 0
    for name in ["summary.json", "productivity.csv", "productivity.json", "overdue.csv", "overdue.json", "errors.csv"]:
        assert (out / name).exists(), name
    summary = json.loads((out / "summary.json").read_text())
    assert summary["rows_read"] == 15
    assert summary["valid_events"] == 12
    assert summary["events_applied"] == 11  # globex event excluded
    assert summary["invalid_rows"] == 3
    assert summary["overdue_tasks"] == 1
    with (out / "overdue.csv").open() as f:
        assert [r["task_id"] for r in csv.DictReader(f)] == ["t2"]
    assert "3 invalid rows skipped" in capsys.readouterr().err
    assert not list(out.glob("*.tmp"))  # atomic writes leave no temp files


def test_json_only_format(sample_jsonl, tmp_path):
    out = tmp_path / "r"
    assert main(["process", str(sample_jsonl), "--out", str(out), "--format", "json", "--as-of", "2026-12-01"]) == 0
    assert (out / "overdue.json").exists() and not (out / "overdue.csv").exists()


def test_strict_mode_stops_at_first_invalid_row(write_jsonl, tmp_path, capsys):
    path = write_jsonl([event(), event(event_id="e2", action="nope")])
    out = tmp_path / "r"
    assert main(["process", str(path), "--out", str(out), "--strict"]) == 1
    err = capsys.readouterr().err
    assert "line 2" in err and "Traceback" not in err
    assert not (out / "summary.json").exists()  # nothing half-written


def test_missing_input_exits_2_without_traceback(tmp_path, capsys):
    assert main(["process", str(tmp_path / "missing.jsonl"), "--out", str(tmp_path)]) == 2
    err = capsys.readouterr().err
    assert err.startswith("error: input file not found") and "Traceback" not in err


def test_invalid_date_argument_is_rejected(sample_jsonl, capsys):
    with pytest.raises(SystemExit) as exc:
        main(["process", str(sample_jsonl), "--as-of", "01/12/2026"])
    assert exc.value.code == 2
    assert "expected YYYY-MM-DD" in capsys.readouterr().err


def test_generate_then_process(tmp_path):
    export = tmp_path / "gen.csv"
    assert main(["generate", str(export), "--events", "2000", "--tasks", "100"]) == 0
    assert main(["process", str(export), "--out", str(tmp_path / "r"), "--as-of", "2026-12-01"]) == 0
    summary = json.loads((tmp_path / "r" / "summary.json").read_text())
    assert summary["valid_events"] == 2000 and summary["invalid_rows"] == 0
    assert summary["tasks"] == 100
