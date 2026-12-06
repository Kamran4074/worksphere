"""CSV and JSON output. Files are written to a temporary name and renamed at the end, so a crash
never leaves a half-written report that looks complete."""

from __future__ import annotations

import csv
import json
import os
from collections.abc import Iterable
from contextlib import contextmanager
from pathlib import Path
from typing import IO, Iterator


@contextmanager
def atomic_open(path: Path, newline: str | None = None) -> Iterator[IO[str]]:
    tmp = path.with_name(path.name + ".tmp")
    try:
        with tmp.open("w", encoding="utf-8", newline=newline) as file:
            yield file
        os.replace(tmp, path)  # atomic on the same filesystem
    finally:
        tmp.unlink(missing_ok=True)


def write_csv(path: Path, rows: Iterable[dict], fieldnames: list[str]) -> int:
    count = 0
    with atomic_open(path, newline="") as file:
        writer = csv.DictWriter(file, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            writer.writerow({k: "" if row.get(k) is None else row[k] for k in fieldnames})
            count += 1
    return count


def write_json(path: Path, data: object) -> None:
    with atomic_open(path) as file:
        json.dump(data, file, indent=2, default=str)
        file.write("\n")


class ErrorLog:
    """Writes invalid rows to errors.csv as they are found (constant memory) and counts them."""

    def __init__(self, path: Path | None, max_samples: int = 5):
        self.count = 0
        self.samples: list[dict] = []
        self._max_samples = max_samples
        self._file = path.open("w", encoding="utf-8", newline="") if path else None
        self._writer = csv.writer(self._file) if self._file else None
        if self._writer:
            self._writer.writerow(["line", "message"])

    def add(self, line: int, message: str) -> None:
        self.count += 1
        if len(self.samples) < self._max_samples:
            self.samples.append({"line": line, "message": message})
        if self._writer:
            self._writer.writerow([line, message])

    def close(self) -> None:
        if self._file:
            self._file.close()
