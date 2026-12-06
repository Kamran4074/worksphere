# worksphere-reports

A reusable Python package that processes large WorkSphere **task-activity exports** (CSV or JSON Lines) and produces
**productivity** and **overdue-work** reports as CSV/JSON, without loading the whole file into memory.

It is a pure library: no network, no database. The FastAPI analytics service (Assessment 06) imports it.

## Setup

```powershell
cd python-package
py -3.11 -m venv .venv
.venv\Scripts\activate          # macOS/Linux: source .venv/bin/activate
pip install -e ".[dev]"
```

## Usage

```powershell
# Process the sample (3 rows in it are deliberately invalid)
worksphere-reports process samples/activity-sample.jsonl --out reports --as-of 2026-12-01 --organization acme

# Create a large synthetic export, then process it
worksphere-reports generate reports/big.jsonl --events 1000000 --tasks 5000
worksphere-reports process reports/big.jsonl --out reports --as-of 2026-12-01

# Tests and benchmark
pytest
python benchmarks/benchmark.py          # or --quick
```

`python -m worksphere_reports ...` works the same as `worksphere-reports ...`.

| Option | Meaning |
|---|---|
| `--out DIR` | output folder (default `reports`) |
| `--as-of YYYY-MM-DD` | the date "overdue" is measured against (default: today) |
| `--organization ID` | only this organization's events (tenant filter) |
| `--format csv\|json\|both` | report formats (default both) |
| `--strict` | stop at the first invalid row; write nothing |

Exit codes: `0` success · `1` invalid row in `--strict` mode · `2` input cannot be processed (missing file,
unsupported type, missing CSV columns, not UTF-8). Errors are one readable line, never a stack trace.

## Input format

One event per row. CSV header or JSON keys:

| Field | Required | Notes |
|---|---|---|
| `event_id` | ✓ | |
| `organization_id`, `project_id`, `task_id` | ✓ | |
| `actor_id` | | |
| `action` | ✓ | `task.created`, `task.status_changed`, `task.assigned`, `task.due_date_changed`, `task.deleted` |
| `occurred_at` | ✓ | ISO 8601; no offset = UTC |
| `status` | for `created` / `status_changed` | `TODO`, `IN_PROGRESS`, `IN_REVIEW`, `DONE` |
| `assignee_id` | | empty on `task.assigned` = unassigned |
| `due_date` | | `YYYY-MM-DD` |

See [samples/activity-sample.jsonl](samples/activity-sample.jsonl) and its output in [samples/output/](samples/output/).

## Output

| File | Content |
|---|---|
| `summary.json` | rows read, valid/invalid rows, events applied, task counts, overdue count, first error samples |
| `productivity.csv/.json` | per assignee: completed, open, overdue tasks, average cycle days, on-time rate |
| `overdue.csv/.json` | open tasks past their due date, most overdue first |
| `errors.csv` | every invalid row: line number + reason (not the row content) |

## How it works

```
file ──► readers.read_events()  ──► reducer.build_task_states() ──► metrics.*() ──► writers
         generator, validates          one TaskState per task         plain dicts      atomic CSV/JSON
         each row with Pydantic        (memory = O(tasks))
```

- **Streaming:** `csv.DictReader` and line-by-line JSON are generators; a row is validated and applied, then dropped.
  Memory depends on the number of **tasks**, not the number of **events**.
- **Validation:** every row goes through the Pydantic model `ActivityEvent`. Bad rows are skipped and written to
  `errors.csv` immediately (constant memory). `--strict` turns the first bad row into a failure.
- **Out-of-order and duplicate rows are safe:** each field remembers when it was set; an older event never overwrites
  a newer value, and applying the same event twice changes nothing.
- **Definitions:** *overdue* = not done, not deleted, `due_date < as_of` (due today is not overdue).
  *Cycle time* = created → done. *On time* = completed on or before the due date.
- **Atomic output:** reports are written to `*.tmp` and renamed, so a crash never leaves a half-written report.

## Benchmark

See [benchmarks/results.txt](benchmarks/results.txt) for the captured run. Streaming memory stays roughly flat as the
file grows; the "load everything" approach grows linearly with the number of events.
