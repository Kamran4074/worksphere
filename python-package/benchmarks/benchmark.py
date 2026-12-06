"""Benchmark: streaming vs. loading the whole export into memory.

    python benchmarks/benchmark.py            # 100k / 300k / 1M events over 5,000 tasks
    python benchmarks/benchmark.py --quick    # small sizes, a few seconds

Peak memory is measured with tracemalloc (Python allocations only), which also slows the run;
the "time" column is measured in a separate run without tracemalloc.
"""

from __future__ import annotations

import argparse
import tempfile
import time
import tracemalloc
from datetime import date
from pathlib import Path

from worksphere_reports import build_task_states, productivity_by_user, read_events
from worksphere_reports.generate import write_events

AS_OF = date(2026, 12, 1)
TASKS = 5_000


def streaming(path: Path) -> int:
    states = build_task_states(read_events(path))
    productivity_by_user(states.values(), AS_OF)
    return len(states)


def load_everything(path: Path) -> int:
    events = list(read_events(path))  # the naive approach: every event in a list first
    states = build_task_states(events)
    productivity_by_user(states.values(), AS_OF)
    return len(states)


def measure(fn, path: Path) -> tuple[float, float]:
    start = time.perf_counter()
    fn(path)
    seconds = time.perf_counter() - start
    tracemalloc.start()
    fn(path)
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    return seconds, peak / 1_048_576


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--quick", action="store_true")
    args = parser.parse_args()
    sizes = [10_000, 30_000, 100_000] if args.quick else [100_000, 300_000, 1_000_000]

    print(f"{'events':>10} {'file MB':>8} | {'stream s':>8} {'stream MB':>9} | {'load-all s':>10} {'load-all MB':>11}")
    with tempfile.TemporaryDirectory() as tmp:
        for n in sizes:
            path = write_events(Path(tmp) / f"export-{n}.jsonl", events=n, tasks=TASKS)
            size_mb = path.stat().st_size / 1_048_576
            s_time, s_mem = measure(streaming, path)
            # Loading 1M events would need well over a GB: only measure it for the smaller files.
            l_time, l_mem = measure(load_everything, path) if n <= sizes[1] else (float("nan"), float("nan"))
            print(f"{n:>10,} {size_mb:>8.1f} | {s_time:>8.1f} {s_mem:>9.1f} | {l_time:>10.1f} {l_mem:>11.1f}")


if __name__ == "__main__":
    main()
