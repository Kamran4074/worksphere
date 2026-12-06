"""Latency of POST /v1/analytics/summary for growing task counts (in-process, no network).

    python benchmarks/benchmark.py
"""

from __future__ import annotations

import random
import statistics
import time
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

KEY = "benchmark-key-benchmark-key-benchmark-key"
STATUSES = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"]


def make_tasks(n: int, seed: int = 1) -> list[dict]:
    rng = random.Random(seed)
    base = datetime(2026, 9, 1, tzinfo=UTC)
    tasks = []
    for i in range(n):
        created = base + timedelta(hours=rng.randrange(2000))
        status = rng.choice(STATUSES)
        tasks.append({
            "id": f"t{i}",
            "organization_id": "acme",
            "project_id": f"p{i % 20}",
            "status": status,
            "assignee_id": f"u{rng.randrange(30)}",
            "due_date": (created + timedelta(days=rng.randrange(5, 40))).date().isoformat(),
            "created_at": created.isoformat(),
            "completed_at": (created + timedelta(days=rng.randrange(1, 30))).isoformat() if status == "DONE" else None,
        })
    return tasks


def main() -> None:
    client = TestClient(create_app(Settings(api_key=KEY, max_tasks=50_000, log_level="WARNING")))
    print(f"{'tasks':>8} | {'median ms':>9} {'p95 ms':>8} | {'service ms':>10}")
    for n in [100, 1_000, 10_000, 50_000]:
        body = {"organization_id": "acme", "as_of": "2026-12-02", "tasks": make_tasks(n)}
        timings, compute = [], []
        runs = 20 if n <= 1_000 else 5
        for _ in range(runs):
            start = time.perf_counter()
            res = client.post("/v1/analytics/summary", json=body, headers={"X-API-Key": KEY})
            timings.append((time.perf_counter() - start) * 1000)
            assert res.status_code == 200, res.text
            compute.append(res.json()["meta"]["durationMs"])
        timings.sort()
        p95 = timings[min(len(timings) - 1, int(0.95 * len(timings)))]
        print(f"{n:>8,} | {statistics.median(timings):>9.1f} {p95:>8.1f} | {statistics.median(compute):>10.1f}")


if __name__ == "__main__":
    main()
