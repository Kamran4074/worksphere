# Assessment 05: Advanced Python Processing

**Branch:** `feat/a05-python` · **Tag:** `assessment-05`

## 1. Objective

Create a reusable Python package to process large task-activity exports, calculate productivity metrics, identify
overdue work, and produce CSV/JSON reports without loading the entire dataset into memory.

## 2. What I built

`python-package/`: the installable package **`worksphere_reports`** (Python 3.11, Pydantic 2, pytest) with a CLI.

| Module | Responsibility |
|---|---|
| `models.py` | `ActivityEvent` (Pydantic: one export row, validated) and `TaskState` (one task's current state) |
| `readers.py` | Streaming CSV / JSON Lines readers (generators). Invalid rows → `RowError(line, message)` |
| `reducer.py` | Applies events to per-task state. Memory = O(tasks), order-independent, duplicate-safe |
| `metrics.py` | Productivity per assignee, overdue tasks, summary counters |
| `writers.py` | CSV/JSON writers with atomic rename; `errors.csv` written row by row |
| `report.py` | `process_file()`: ties everything together (used by the CLI) |
| `cli.py` | `worksphere-reports process …` / `generate …`, clean exit codes |
| `generate.py` | Synthetic export generator for samples, tests and the benchmark |

Sample input with 3 deliberately broken rows: `samples/activity-sample.jsonl`; its reports: `samples/output/`.

## 3. How to run

```powershell
cd python-package
py -3.11 -m venv .venv
.venv\Scripts\activate
pip install -e ".[dev]"

worksphere-reports process samples/activity-sample.jsonl --out reports --as-of 2026-12-01 --organization acme
pytest
python benchmarks/benchmark.py
```

## 4. Design decisions

1. **Generators end to end.** `read_events()` yields one validated event at a time; nothing builds a list of events.
   The only things kept in memory are one `TaskState` per task and the final report rows.
2. **State per task instead of per event.** Reports need each task's *current* status, assignee and due date, so
   memory grows with the number of tasks, not with the size of the file.
3. **Order-independent and idempotent.** Each field stores the timestamp it was set at; an older event never
   overwrites a newer value. Re-applying an event changes nothing, so duplicated rows in an export, or two
   overlapping exports, cannot double-count. No set of seen event IDs is needed (that would be O(events) memory).
4. **Validate every row; don't stop on the first bad one.** Real exports contain bad rows. They are skipped and
   written to `errors.csv` (line + reason, never the row content). `--strict` exists for pipelines that must fail.
5. **Clean failures.** Missing file, wrong extension, missing CSV columns, non-UTF-8 input → exit code 2 with one
   readable line. No stack traces.
6. **Atomic output files.** Write `*.tmp`, then rename. A crash never leaves a report that looks complete but isn't.
7. **Tenant filter.** `--organization` processes one organization only, and is tested.
8. **Stdlib CLI (`argparse`).** No extra dependency to explain; the only runtime dependency is Pydantic.

## 5. Tests

`pytest` (32 tests):

| File | Covers |
|---|---|
| `test_readers.py` | valid JSONL/CSV, CSV ≡ JSONL, empty cells, UTC handling, 7 invalid-row cases with line numbers, broken JSON lines, missing file, unsupported extension, missing CSV columns, non-UTF-8, laziness |
| `test_metrics.py` | status flow and cycle time, reopened task, **shuffled order gives the same result**, **duplicates don't double-count**, overdue boundary (due today ≠ overdue), done/deleted/no-due-date never overdue, tenant filter, sample-file numbers |
| `test_cli.py` | all report files written, JSON-only, strict mode (exit 1, nothing written), missing input (exit 2, no traceback), bad `--as-of`, generate → process |

Captured run:

```
32 passed in 0.53s
```

### Benchmark (`benchmarks/benchmark.py`, 5,000 tasks)

```
    events  file MB | stream s stream MB | load-all s load-all MB
   100,000     24.8 |      0.9       3.1 |        1.2       117.5
   300,000     74.2 |      2.7       3.1 |        3.7       350.8
 1,000,000    247.3 |      8.6       3.1 |        nan         nan
```

(peak Python memory via `tracemalloc`; Windows 11, Python 3.11)

Streaming memory stays roughly flat (it depends on the 5,000 tasks); loading everything grows with the number of
events and is not even attempted for 1M events.

## 6. Evidence to add before submitting

- [ ] Screenshot of `pytest` (32 passing)
- [ ] Screenshot of the CLI processing the sample (summary + warning about 3 invalid rows) and of `errors.csv`
- [ ] Screenshot of the benchmark table
- [ ] Optional: the 1M-event file processed with Task Manager open, showing flat memory

## 7. Known limitations

- Reports describe the **final** state of each task in the export, not history at an arbitrary past date.
- Cycle time is created → done; time spent in each status is not tracked.
- `tracemalloc` counts Python allocations only; the process RSS is somewhat higher.
- Rows are processed in a single process; for files much larger than today's, the next step would be
  splitting by organization and processing in parallel.

## 8. How it works / how to change it / likely questions

**Change requests you may get:**
- *"Treat tasks due today as overdue"* → `TaskState.is_overdue`: change `<` to `<=` and update the boundary test.
- *"Add a 'tasks completed per project' report"* → new function in `metrics.py` (same pattern as
  `productivity_by_user`), then two lines in `report.py` to write it.
- *"Support a new action, e.g. `task.priority_changed`"* → add it to `Action` in `models.py` and handle it in
  `apply_event`.
- *"Fail if more than 5% of rows are invalid"* → compare `summary.invalid_rows / rows_read` in `cli.py` and return 1.

**Likely questions:**
- *How do you know it doesn't load the whole file?* The reader is a generator (`yield`), the reducer consumes it in a
  `for` loop, and the benchmark shows memory flat from 100k to 1M events.
- *What if events arrive out of order?* Each field keeps its timestamp; `test_events_in_any_order_give_the_same_result`
  shuffles the rows and gets the same state.
- *What if the same event appears twice?* Applying it again produces the same state; tested.
- *Why Pydantic for each row?* Same validation style as the FastAPI service (A06), with clear per-field messages.
- *What does memory depend on?* The number of tasks (one small object each) and the report rows.

## 9. Demo video script (3–5 min)

1. (40 s) Show the folder structure and `models.py`: the export row and the Pydantic validation.
2. (60 s) Run the CLI on the sample: summary, warning about 3 invalid rows, open `errors.csv`, `overdue.csv`.
3. (40 s) Explain `read_events()` (generator) → `build_task_states()` (one state per task) → metrics.
4. (40 s) Run `python benchmarks/benchmark.py --quick`: streaming vs load-all memory.
5. (40 s) Run `pytest`; point at the shuffle and duplicate tests.
